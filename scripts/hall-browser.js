// Browser shell for the same compiled WXML, WXSS and Page that ship in WeChat.
let appPage, session, toastTimer;
const main = document.querySelector('main');
const toast = document.querySelector('output');
const notify = (title) => {
  toast.textContent = title;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 2300);
};
// Use the browser top layer. Keep the safe action focused, including on Enter.
function confirmChoice({ title, content, success }) {
  if (document.querySelector('dialog[open]')) return;
  const url = location.href;
  const box = document.createElement('dialog');
  box.className = 'decision';
  box.setAttribute('aria-labelledby', 'decision-title');
  box.setAttribute('aria-describedby', 'decision-body');
  box.innerHTML =
    '<h2 id="decision-title"></h2><p id="decision-body"></p><form method="dialog"><button value="no" autofocus>取消</button><button value="yes">确认</button></form>';
  box.querySelector('h2').textContent = title;
  box.querySelector('p').textContent = content;
  const choices = {
    '生成一次性找回码？': '生成新码',
    '使用找回码并退出原设备？': '找回账号',
    '断开 Agent？': '断开',
    '退出本设备？': '退出',
    请先保存找回码: '生成找回码',
    '另开一间房？': '另开房间',
    '离开当前页面？': '离开',
    '放弃昵称修改？': '放弃修改',
    '换一个游戏？': '换游戏',
    '使用新版规则？': '用新版开局',
    '先回大厅？': '回大厅',
    '停止本次计时？': '停止计时',
    '关闭好友与对局授权？': '关闭授权',
    '允许查看好友与对局？': '允许',
  };
  if (title === '账号已找回') {
    box.classList.add('replacement');
    box.querySelector('[value=no]').textContent = '稍后';
    choices[title] = '生成新找回码';
  }
  if (title.startsWith('让「') && title.endsWith('」退出？'))
    choices[title] = '移除设备';
  if (title === '解散房间？') choices[title] = '解散房间';
  const yes = box.querySelector('[value=yes]');
  yes.textContent =
    choices[title] ||
    (title.startsWith('允许')
      ? '允许'
      : title.startsWith('移除')
        ? '移除'
        : '确认');
  box.onclose = () => {
    box.remove();
    success({
      confirm:
        box.returnValue === 'yes' && location.href === url && !box.invalid,
    });
  };
  document.body.append(box);
  box.showModal();
}
window.wx = {
  createVideoContext: () => ({
    pause() {
      movie?.pause();
    },
    seek(time) {
      if (movie) movie.currentTime = time;
    },
  }),
  getMenuButtonBoundingClientRect: () => ({ top: 0 }),
  hideShareMenu() {},
  showShareMenu() {},
  stopPullDownRefresh() {},
  pageScrollTo: () => scrollTo(0, 0),
  showToast: ({ title }) => notify(title),
  showModal: confirmChoice,
  setClipboardData({ data, success, fail }) {
    navigator.clipboard?.writeText(data).then(success, fail) || fail();
  },
};
async function rpc(b, path = '/api/hall') {
  const headers = session ? { 'X-Yipai-Player': session } : {};
  let response;
  try {
    response = await fetch(
      path,
      b
        ? {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(b),
          }
        : { headers },
    );
  } catch {
    throw Error('网络暂时断开，请重试');
  }
  if (response.headers.get('X-Yipai-Session') === 'changed') {
    restartHall();
    throw Error('登录身份已变化');
  }
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error || '暂时无法连接一拍'), {
      status: response.status,
    });
  return data;
}
function invite() {
  const h = new URLSearchParams(location.hash.slice(1));
  const pin = h.get('connect') || '';
  if (pin) history.replaceState(null, '', location.pathname + '#connect');
  return {
    friends: h.has('friends'),
    friend: h.get('friend'),
    play: h.get('play'),
    join: h.get('join'),
    pin: /^[a-f0-9]{10}$/i.test(pin) ? pin.toUpperCase() : '',
    invite: h.get('invite'),
    room: h.get('room'),
    connect: h.has('connect'),
    resume: h.has('resume'),
    login: h.has('login'),
    page: ['profile', 'register', 'create', 'records'].find((k) => h.has(k)),
  };
}
let movie;
window.YipaiBrowser = {
  confirming: () => !!document.querySelector('dialog[open]'),
  clip: (b) => rpc(b, '/api/hall/clip'),
  videoTime: () => movie?.currentTime || 0,
  chooseClip() {
    return new Promise((resolve, reject) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'video/mp4,video/quicktime';
      input.oncancel = () => resolve(null);
      input.onchange = () => {
        const file = input.files[0];
        if (!file) return resolve(null);
        if (file.size > 8388608)
          return reject(Error('视频超过 8 MB，请先截短'));
        const reader = new FileReader();
        reader.onerror = () => reject(Error('读取视频失败，请重选'));
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(file);
      };
      input.click();
    });
  },
  clipURL(data) {
    return URL.createObjectURL(
      new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], {
        type: 'video/mp4',
      }),
    );
  },
  discardClip(url) {
    if (movie) {
      movie.pause();
      movie.removeAttribute('src');
      movie = null;
    }
    URL.revokeObjectURL(url);
  },
  web: true,
  origin: location.origin,
  async call(b) {
    if (!session) {
      const home = await rpc();
      if (!session)
        watchInvites(() => {
          if (
            appPage.visible &&
            !appPage.data.busy &&
            !appPage.data.running &&
            !appPage.decision
          ) {
            appPage.stop();
            appPage.poll();
          }
        });
      session = home.me.id;
      appPage.data.accountEnabled = home.accountEnabled;
      if (home.sessionExpired) notify('此设备已退出，可在「我的」重新登录');
      if (b.op === 'home') return home;
    }
    return rpc(b.op === 'home' ? null : b);
  },
  address(id, code, screen, card) {
    const h = ['register', 'records', 'create', 'profile'].includes(screen)
      ? '#' + screen
      : screen === 'suggestion'
        ? '#play=' + encodeURIComponent(card)
        : screen === 'preview' && !code && card
          ? '#join=' + encodeURIComponent(card)
          : screen === 'contact' && card
            ? '#friend=' + encodeURIComponent(card)
            : screen === 'trial'
              ? '#play=number'
              : screen === 'friends'
                ? '#friends'
                : code
                  ? '#invite=' + encodeURIComponent(code)
                  : id
                    ? '#room=' + encodeURIComponent(id)
                    : screen === 'agent'
                      ? '#connect'
                      : screen === 'account'
                        ? '#login'
                        : '';
    if (location.hash !== h)
      history.replaceState(null, '', location.pathname + h);
  },
  async share(url, title, friend = false) {
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      this.manualCopy(url, friend);
    }
  },
  manualInstruction(text) {
    window.prompt('无法访问剪贴板，请手动复制给自己的助手', text);
  },
  manualCopy(url, friend) {
    window.prompt(
      friend
        ? '请手动复制好友链接，或让朋友扫码'
        : '请手动复制邀请链接，私发给朋友',
      url,
    );
  },
  reports() {
    location.href = '/#/reports';
  },
  week() {
    location.href = '/week.html';
  },
  visit(key) {
    const paths = {
      studio: 'studio',
      works: 'mine/works',
      solo: 'mine',
      weeks: 'archive',
      reports: 'reports',
    };
    if (Object.hasOwn(paths, key)) location.href = '/#/' + paths[key];
  },
  more() {
    location.href = '/#/quick';
  },
};
const tree = $gwx('./pages/hall/index.wxml');
const buildNode = (x) => {
  if (typeof x !== 'object') return document.createTextNode(String(x));
  if (x.tag === 'wx-video') {
    const src = x.attr.src;
    if (!src.startsWith('blob:')) throw Error('无效的短片地址');
    if (!movie || movie.src !== src) {
      movie = document.createElement('video');
      movie.className = 'reel-video';
      movie.controls = true;
      movie.playsInline = true;
      movie.id = 'reel';

      movie.ontimeupdate = () =>
        appPage.movieTime({ detail: { currentTime: movie?.currentTime || 0 } });
      movie.onerror = () => appPage.movieError();
      movie.src = src;
    }
    return movie;
  }
  const multiline = x.tag === 'wx-textarea';
  const field = x.tag === 'wx-input' || multiline;
  const n = document.createElement(
    multiline ? 'textarea' : field ? 'input' : x.tag,
  );
  const fire = (method, value) =>
    appPage[method]({ currentTarget: n, detail: { value } });
  for (const [k, v] of Object.entries(x.attr || {})) {
    if (k === 'bindtap') {
      n.setAttribute('role', 'button');
      n.tabIndex = 0;
      n.onclick = () => {
        if (!n.hasAttribute('disabled') && !appPage.data.busy) {
          if (
            appPage.data.offline &&
            [
              'play',
              'choose',
              'accept',
              'join',
              'firstNumber',
              'joinNumber',
              'game',
              'submitCustom',
              'submitMetric',
              'create',
              'replayRecord',
              'again',
              'race',
              'connect',
              'friend',
              'record',
              'registerPlayer',
            ].includes(v)
          )
            return notify('网络已断开，恢复后再试');
          fire(v);
        }
      };
      n.onkeydown = n.onkeyup = keyboardPress;
      n.onblur = () => {
        if (pressed === n) release();
      };
      n.action = v;
    } else if (k === 'src') {
      if (
        !/^\/art\/[a-z0-9-]+\.(webp|svg)$/.test(v) &&
        !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v)
      )
        throw Error('Unknown artwork');
      n.style.backgroundImage = 'url("' + v + '")';
    } else if (k === 'bindinput') {
      n.oninput = (e) => {
        if (v !== 'searchInput' || !e.isComposing) fire(v, n.value);
      };
      if (v === 'searchInput') n.oncompositionend = () => fire(v, n.value);
    } else if (k === 'bindconfirm')
      n.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) fire(v, n.value);
      };
    else if (field && k === 'type' && v === 'digit') n.inputMode = 'decimal';
    else if (v !== false && v !== undefined && v !== null)
      // wcc normalizes aria-label / aria-expanded into camelCase.
      n.setAttribute(k.replace(/^aria(?=[A-Z])/, 'aria-'), String(v));
  }
  if (
    appPage.data.offline &&
    ['choose', 'firstNumber', 'joinNumber', 'record', 'accept'].includes(
      n.action,
    )
  )
    n.setAttribute('disabled', '');
  if (n.action && n.hasAttribute('disabled')) {
    n.tabIndex = -1;
    n.setAttribute('aria-disabled', 'true');
  }
  if (field) {
    if (multiline) n.value = x.attr.value || '';
    n.autocomplete = 'off';
    if (n.dataset.field === 'backup') n.type = 'password';
    if (n.dataset.field === 'login') n.inputMode = 'numeric';
    if (
      ['login', 'pin', 'backup', 'friend', 'code'].includes(n.dataset.field)
    ) {
      n.spellcheck = false;
      n.setAttribute('autocorrect', 'off');
    }
    if (['progressAt', 'resultAt'].includes(n.dataset.field)) n.type = 'time';
    if (!n.hasAttribute('aria-label'))
      n.setAttribute('aria-label', n.placeholder || n.dataset.field);
  }
  for (const c of x.children || []) n.appendChild(buildNode(c));
  if (n.classList.contains('timing')) {
    const { running, elapsed, practiceResult, screen } = appPage.data;
    const label = n.firstChild.textContent.trim();
    n.classList.remove('primary');
    n.classList.add('timepad');
    n.classList.toggle('held', running);
    n.setAttribute('aria-label', label);
    n.setAttribute('aria-keyshortcuts', 'Enter Space');
    n.innerHTML = dialFace;
    const clock = n.querySelector('strong');
    clock.className = 'elapsed';
    clock.setAttribute('aria-hidden', 'true');
    clock.textContent = running
      ? elapsed
      : screen === 'practice' && practiceResult
        ? practiceResult.split(' ')[0]
        : '0.000';
    n.querySelector('.grip').textContent = label;
  }
  return n;
};
// The WXML renderer emits custom elements. Give each screen an outline without
// making any of the buttons inside a section header part of its accessible name.
function outlineHall() {
  const title =
    main.querySelector('.home .intro .big') ||
    main.querySelector('.nav .brand');
  if (!title) return;
  title.setAttribute('role', 'heading');
  title.setAttribute('aria-level', '1');
  title.tabIndex = -1;
  for (const label of main.querySelectorAll('.heading, .h1')) {
    if (label.closest('[role=button]') || label.querySelector('[role=button]'))
      continue;
    label.setAttribute('role', 'heading');
    label.setAttribute('aria-level', '2');
  }
  return title;
}
window.Page = (page) => {
  appPage = page;
  page.data.offline = !navigator.onLine;
  try {
    page.data.justRecovered = sessionStorage.getItem('yp-recovered') === 'yes';
    sessionStorage.removeItem('yp-recovered');
  } catch {
    /* Storage may be disabled in an embedded browser. */
  }
  Object.assign(page, accountPage);
  const returnTargets = new Map();
  page.setData = (patch) => {
    // Do not replace a running timing button between pointerdown and click.
    if (patch.elapsed && Object.keys(patch).length === 1) {
      page.data.elapsed = patch.elapsed;
      const timer = main.querySelector('.timing .elapsed');
      if (timer) timer.textContent = patch.elapsed;
      return;
    }
    const prev = { ...page.data };
    const active = document.activeElement;
    const focused =
      main.contains(active) && (active.action || active.dataset.field);
    const keyboard = main.contains(active) && active.matches(':focus-visible');
    const selection =
      focused && active.selectionStart != null
        ? [active.selectionStart, active.selectionEnd]
        : null;
    resetTilt();
    release();
    Object.assign(page.data, patch);
    if (prev.screen !== page.data.screen) {
      clearTimeout(toastTimer);
      toast.hidden = true;
    }
    document.title = page.data.title
      ? page.data.title + ' · 一拍'
      : '一拍 · 和朋友一起玩';
    const fragment = tree(page.data);
    const playing = movie && !movie.paused;
    main.replaceChildren(buildNode(fragment));
    const desk = document.querySelector('#desk-nav');
    const hub = [
      'friends',
      'profile',
      'records',
      'search',
      'agent',
      'create',
      'account',
    ].includes(page.data.screen);
    if (hub && page.data.loaded && !desk.childElementCount) {
      desk.innerHTML =
        '<a href="/mini.html" class="logo" aria-label="一拍大厅"><img src="/art/logo.svg" alt="">一拍</a><nav aria-label="主导航"><a href="/mini.html#connect">Agent</a><a href="/mini.html#friends">朋友</a><a href="/mini.html#profile">我的</a><a href="/mini.html#create">创建</a></nav>';
    } else if (!hub && desk.childElementCount) desk.replaceChildren();
    if (hub)
      for (const a of desk.querySelectorAll('nav a')) {
        const section =
          { agent: 'connect', account: 'profile', records: 'profile' }[
            page.data.screen
          ] || page.data.screen;
        if (a.hash === '#' + section) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    const title = outlineHall();
    if (playing && movie?.isConnected) movie.play().catch(() => {});
    if (page.dirty)
      for (const n of main.querySelectorAll('input,textarea'))
        n.value = page.fields[n.dataset.field] ?? n.value;
    if (keyboard && prev.screen !== page.data.screen) {
      if (active.action === 'nav' && active.dataset.to)
        returnTargets.set(prev.screen, active.dataset.to);
      const back =
        active.action === 'back' && returnTargets.get(page.data.screen);
      const restore =
        back &&
        [...main.querySelectorAll('[data-to]')].find(
          (node) => node.dataset.to === back,
        );
      (restore || title)?.focus({ preventScroll: true });
      if (restore)
        requestAnimationFrame(() => {
          if (document.activeElement === restore)
            restore.scrollIntoView({ block: 'nearest' });
        });
    } else if (
      (focused || active.getAttribute('aria-level') === '1') &&
      prev.screen === page.data.screen &&
      prev.room?.id === page.data.room?.id &&
      prev.room?.seq === page.data.room?.seq
    ) {
      const target = !focused
        ? title
        : [
            ...main.querySelectorAll(
              'input,textarea,[role=button]:not([disabled])',
            ),
          ].find(
            (n) =>
              n.action === active.action &&
              JSON.stringify(n.dataset) === JSON.stringify(active.dataset),
          );
      target?.focus({ preventScroll: true });
      if (selection) target?.setSelectionRange(...selection);
    }
    hallTransition(prev, page.data);
    const { screen, turn, picking, error } = page.data;
    const status = document.getElementById('turn-status');
    const message =
      error ||
      (page.data.practiceResult &&
        screen === 'practice' &&
        [page.data.practiceResult, page.data.practiceHint].join('，')) ||
      (picking != null
        ? '正在提交选牌'
        : screen === 'room' && turn?.number
          ? [
              turn.caption,
              turn.heading,
              turn.explanation,
              turn.record,
              turn.next,
              page.data.friendName
                ? '已和' + page.data.friendName + '成为好友'
                : '',
            ]
              .filter(Boolean)
              .join('。')
          : '');
    if (status.textContent !== message) status.textContent = message;
  };
};
function cancelDecision() {
  for (const box of document.querySelectorAll('dialog.decision')) {
    // close fires asynchronously. A second Back can arrive before that event.
    box.invalid = true;
    appPage.decision = null;
    if (box.open) box.close('no');
    // A new confirmation may be rendered in this same hashchange callback.
    // Retire the old accessible title and controls before the next showModal.
    box.remove();
  }
}
document.getElementById('desk-nav').addEventListener('click', (event) => {
  const link = event.target.closest('a');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  const { busy, accountState } = appPage.data;
  const backup =
    accountState?.mode === 'backup' && appPage.data.screen === 'account';
  if (busy || link.href === location.href) return event.preventDefault();
  if (!appPage.dirty && !backup) return;
  event.preventDefault();
  appPage.confirm(
    '离开当前页面？',
    backup ? '找回码只显示这一次，请先确认已保存。' : '还没保存的修改会丢失。',
    () => {
      appPage.dirty = false;
      location.assign(link.href);
    },
  );
});
window.addEventListener('pagehide', cancelDecision);
window.addEventListener('yipai-session-ended', () => {
  appPage.dirty = false;
});
window.addEventListener('beforeunload', (event) => {
  if (
    appPage.data.screen !== 'profile' ||
    !appPage.dirty ||
    appPage.fields.name === appPage.data.me.name
  )
    return;
  event.preventDefault();
  event.returnValue = true;
});
window.addEventListener('hashchange', (event) => {
  cancelDecision();
  if (
    appPage.data.screen === 'profile' &&
    appPage.dirty &&
    appPage.fields.name !== appPage.data.me.name
  ) {
    history.pushState(history.state, '', event.oldURL);
    appPage.protectName(() => history.back());
    return;
  }
  const q = invite();
  if (!appPage.data.loaded) {
    appPage.startQuery = q;
    return appPage.startScreen(q);
  }
  if (q.friend) appPage.load({ op: 'see-friend', card: q.friend });
  else if (q.friends) appPage.load({ op: 'friends' }, 'friends');
  else if (q.play === 'number') appPage.load({ op: 'try-number' });
  else if (q.play) appPage.suggest(q.play);
  else if (q.join) appPage.load({ op: 'preview', id: q.join });
  else if (q.invite) appPage.load({ op: 'preview', code: q.invite });
  else if (q.room) appPage.load({ op: 'room', id: q.room });
  else if (q.connect) appPage.openConnect(q.pin, q.resume);
  else if (q.page) appPage.enterHub(q.page);
  else if (q.login && appPage.data.accountEnabled) appPage.account();
  else appPage.home();
});
document.addEventListener('visibilitychange', () =>
  document.hidden ? appPage.onHide() : appPage.onShow(),
);
window.addEventListener('resize', () => {
  for (const update of window.__rpxRecalculatingFuncs__)
    update({ width: hallWidth() });
});

function updateConnection() {
  if (!appPage) return;
  const offline = !navigator.onLine;
  if (offline) cancelDecision();
  if (offline && appPage.data.screen === 'room') appPage.cancelTimer();
  if (offline && (appPage.data.screen === 'records' || appPage.recordRequest)) {
    if (appPage.recordRequest?.id === appPage.requestId) {
      appPage.requestId++;
      appPage.restoreRecords = appPage.recordRequest.query;
      appPage.recordRequest = null;
      appPage.setData({ busy: false });
    } else if (appPage.data.screen === 'records')
      appPage.restoreRecords = appPage.readTarget();
    appPage.sig = '';
    appPage.setData({ offline, records: null, expanded: '' });
  } else appPage.setData({ offline });
  if (!offline && appPage.visible) appPage.poll();
}
window.addEventListener('offline', updateConnection);
window.addEventListener('online', updateConnection);
