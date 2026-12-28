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
window.wx = {
  getMenuButtonBoundingClientRect: () => ({ top: 0 }),
  hideShareMenu() {},
  showShareMenu() {},
  stopPullDownRefresh() {},
  pageScrollTo: () => scrollTo(0, 0),
  showToast: ({ title }) => notify(title),
  showModal: ({ title, content, success }) =>
    success({ confirm: window.confirm(title + '\n' + content) }),
  setClipboardData({ data, success, fail }) {
    navigator.clipboard?.writeText(data).then(success, fail) || fail();
  },
};
async function rpc(b) {
  let response;
  try {
    response = await fetch(
      '/api/hall',
      b
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(b),
          }
        : {},
    );
  } catch {
    throw Error('网络暂时断开，请重试');
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.error || '暂时无法连接一拍');
  return data;
}
function invite() {
  const h = new URLSearchParams(location.hash.slice(1));
  return { invite: h.get('invite'), room: h.get('room') };
}
window.YipaiBrowser = {
  web: true,
  origin: location.origin,
  async call(b) {
    if (!session) {
      const home = await rpc();
      session = true;
      if (b.op === 'home') return home;
    }
    return rpc(b.op === 'home' ? null : b);
  },
  address(id, code) {
    const h = code
      ? '#invite=' + encodeURIComponent(code)
      : id
        ? '#room=' + encodeURIComponent(id)
        : '';
    if (location.hash !== h)
      history.replaceState(null, '', location.pathname + h);
  },
  async share(url, title) {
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
      notify('邀请链接已复制，发给朋友就能进房');
    } catch {
      window.prompt('复制邀请链接发给朋友', url);
    }
  },
  reports() {
    location.href = '/#/reports';
  },
  week() {
    location.href = '/week.html';
  },
  more() {
    location.href = '/#/quick';
  },
};
const tree = $gwx('./pages/hall/index.wxml');
const buildNode = (x) => {
  if (typeof x !== 'object') return document.createTextNode(String(x));
  const field = x.tag === 'wx-input';
  const n = document.createElement(field ? 'input' : x.tag);
  const fire = (method, value) =>
    appPage[method]({ currentTarget: n, detail: { value } });
  for (const [k, v] of Object.entries(x.attr || {})) {
    if (k === 'bindtap') {
      n.setAttribute('role', 'button');
      n.tabIndex = 0;
      n.onclick = () => {
        if (!n.hasAttribute('disabled')) fire(v);
      };
      n.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          n.click();
        }
      };
    } else if (k === 'src') {
      if (!/^\/art\/[a-z0-9-]+\.(webp|svg)$/.test(v))
        throw Error('Unknown artwork');
      n.style.backgroundImage = 'url("' + v + '")';
    } else if (k === 'bindinput') n.oninput = () => fire(v, n.value);
    else if (k === 'bindconfirm')
      n.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) fire(v, n.value);
      };
    else if (field && k === 'type' && v === 'digit') n.inputMode = 'decimal';
    else if (v !== false && v !== undefined && v !== null)
      n.setAttribute(k, String(v));
  }
  if (field) {
    n.autocomplete = 'off';
    n.setAttribute('aria-label', n.placeholder || n.dataset.field);
  }
  for (const c of x.children || []) n.appendChild(buildNode(c));
  return n;
};
window.Page = (page) => {
  appPage = page;
  page.setData = (patch) => {
    Object.assign(page.data, patch);
    const fragment = tree(page.data);
    main.replaceChildren(buildNode(fragment));
    if (page.dirty)
      for (const n of main.querySelectorAll('input'))
        n.value = page.fields[n.dataset.field] ?? n.value;
  };
};
window.addEventListener('hashchange', () => {
  const q = invite();
  if (q.invite) appPage.load({ op: 'preview', code: q.invite });
  else if (q.room) appPage.load({ op: 'room', id: q.room });
  else appPage.home();
});
document.addEventListener('visibilitychange', () =>
  document.hidden ? appPage.onHide() : appPage.onShow(),
);
window.addEventListener('resize', () => {
  for (const update of window.__rpxRecalculatingFuncs__)
    update({ width: main.clientWidth });
});
