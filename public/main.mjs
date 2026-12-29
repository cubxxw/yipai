import { archiveList } from './week.mjs';
import {
  demoPage,
  directGames,
  arenaPage,
  invites as raceInvites,
  createPage,
  racePage,
  reportsPage,
  raceAction,
  landing,
} from './races.mjs';
let race;
import { frontCard, agentAction, agentPage } from './agent.mjs';
import { isGuess, topicCount } from './shared/registry.mjs';
import { offerLink } from './invites.mjs';
import { ending } from './shared/story.mjs';
import {
  app,
  $,
  modal,
  esc,
  ic,
  b,
  link,
  title,
  img,
  avatar,
  avatars,
  id,
  request,
  copy,
  panel,
  toast,
  go,
  close,
} from './ui.mjs';
import { base, catalog, randomRound, rules, topic } from './shared/rules.mjs';
import { play, result, stop, previewRound } from './play.mjs';
import { watchInvites } from './shared/invites.mjs';
import { editor, read, aiPanel, importAI, aiPrompt } from './studio.mjs';
let state,
  route,
  arg,
  current,
  room,
  editing,
  preview = false,
  serial = 0,
  returnTo = '',
  shareData = null,
  replyTo = '',
  opponent = null,
  previousQ = -1;
const games = () => [...catalog, ...state.list];
const game = (k) => games().find((g) => g.id === k);
const friends = () => state.edges.filter((x) => x.status === 'friend');
const byId = (x) => state.edges.find((p) => p.id === x);
const invites = () => state.feed.filter((r) => !r.played);
const inbox = () =>
  state.arena.invited.length +
  invites().length +
  state.edges.filter((p) => p.status === 'pending').length;
const empty = (t, ctl = '') =>
  '<div class="empty"><p>' + esc(t) + '</p>' + ctl + '</div>';
const mini = (a, t) => b(a, t, 'soft mini');
const symbol = (a, n, t) => b(a, ic(n), 'iconBtn', t);
const row = (html) => '<div class="row">' + html + '</div>';
const sub = (h, action = '', icon = '') =>
  '<div class="row between sub"><h2>' +
  (icon ? ic(icon) : '') +
  esc(h) +
  '</h2>' +
  action +
  '</div>';
const nav = (u, t) =>
  link(
    u,
    t,
    !u
      ? ['', 'official', 'community'].includes(route)
        ? 'active'
        : ''
      : route === u
        ? 'active'
        : '',
  );
function layout(content, cls = '') {
  if (route === 'quick') cls = 'home';
  const me = state.me;
  const unified = !!document.querySelector('meta[name=yipai-hall]');
  const parentLink =
    unified && route === 'archive'
      ? '<a class="minor" href="/mini.html#records">‹ 对局记录</a>'
      : unified && route === 'reports'
        ? '<a class="minor" href="/mini.html#profile">‹ 我的</a>'
        : '';
  const brand = unified
    ? '<a class="logo" href="/mini.html"><img src="art/logo.svg" alt="">一拍</a>'
    : link('', '<img src="art/logo.svg" alt="">一拍', 'logo');
  const n =
    '<nav>' +
    nav('friends', '朋友' + (inbox() ? '<i>' + inbox() + '</i>' : '')) +
    nav(
      'reports',
      '战报' +
        (state.arena.reports.some((x) => !x.seen)
          ? '<i aria-label="有未读战报"></i>'
          : ''),
    ) +
    '</nav>';
  const search = state.list.length
    ? symbol('search', 'search', '搜索玩法')
    : '';
  app.innerHTML =
    '<header class="top wrap">' +
    brand +
    (unified
      ? '<div class="hall-links"><a href="/mini.html#connect">Agent</a><a href="/mini.html#friends">朋友</a><a href="/mini.html#profile">我的</a>' +
        '<a class="create" href="/mini.html#create">创建</a>' +
        '</div>'
      : '<div class="tools">' +
        search +
        n +
        link(
          route === 'quick' ? 'studio' : 'create',
          ic('add') + '创建',
          'create',
        ) +
        '<a href="#/mine" class="face" aria-label="我的">' +
        avatar(me) +
        '</a></div>') +
    '</header>' +
    (unified ? '<aside id="room-inbox" role="status" hidden></aside>' : '') +
    '<main class="wrap ' +
    cls +
    '">' +
    parentLink +
    content +
    '</main>';
}
const art = (g) =>
  g.kind === 'story' && g.config ? g.config.scenes[0].art : g.kind;
const cards = (arr) =>
  '<div class="grid">' +
  arr
    .map((g) =>
      link(
        'g/' + g.id,
        '<div class="cover"><img src="' +
          img(art(g)) +
          '" alt=""><div class="legend"><h3>' +
          esc(g.title) +
          '</h3>' +
          (!g.official ? '<small>' + esc(g.author) + '</small>' : '') +
          '</div>' +
          ic('start') +
          '</div>',
        'tile',
      ),
    )
    .join('') +
  '</div>';
function discover() {
  const home = route === 'quick' || route === '';
  const list = home
    ? catalog.filter((x) => x.home && x.kind !== 'know')
    : catalog;
  const community = state.list.length
    ? sub(
        '玩家创作',
        home && state.list.length > 6
          ? link('community', '全部' + ic('right'), 'minor')
          : '',
      ) + cards(home ? state.list.slice(0, 6) : state.list)
    : '';
  const call = invites()[0];
  const completed =
    home &&
    state.feed.find(
      (x) =>
        x.state === 'done' &&
        x.owner === state.me.id &&
        x.updated > Number(localStorage.getItem('yp-seen-' + state.me.id) || 0),
    );
  const incoming =
    home && call
      ? link(
          'r/' + call.id,
          avatar(call.players[0]) +
            '<strong class="grow">' +
            esc(call.players[0].name) +
            ' 邀你玩「' +
            esc(call.game.title) +
            '」</strong>' +
            ic('right'),
          'entry incoming',
        )
      : completed
        ? link(
            'r/' + completed.id,
            avatar(completed.players[1]) +
              esc(completed.players[1].name) +
              ' 已接招 · 看结果' +
              ic('right'),
            'entry incoming',
          )
        : home && state.intro?.peer
          ? link(
              'friends',
              ic('star') +
                '有人也选了「' +
                esc(state.intro.label) +
                '」' +
                ic('right'),
              'entry incoming',
            )
          : '';
  if (route === '') return layout(arenaPage(state, incoming), 'arena');
  layout(
    incoming +
      (home ? frontCard(state.card) : '') +
      (route !== 'community'
        ? sub(home ? '换个玩法' : '全部玩法') + cards(list)
        : '') +
      (home
        ? link('official', '全部玩法' + ic('right'), 'allGames minor')
        : '') +
      (route === 'community'
        ? community ||
          '<div class="community-empty"><img alt="" src="art/meet.webp"><h1>这里还没有作品</h1>' +
            link('studio', '创作第一个玩法', 'primary') +
            '</div>'
        : home
          ? community
          : ''),
  );
  if (home) start(state.card.game, null, '', $('.featured'));
}
const who = (p) => (p.id === state.me.id ? '你' : p.name);
const caption = (r) =>
  r.state === 'solo'
    ? r.game.kind === 'know'
      ? '我的选择'
      : '个人成绩'
    : r.players
        .map(who)
        .concat(r.recipient && r.state === 'open' ? [who(r.recipient)] : [])
        .join('、');
const logs = (arr) =>
  arr
    .map((r) =>
      link(
        'r/' + r.id,
        '<img src="' +
          img(r.game.kind) +
          '" alt=""><div class="grow"><h3>' +
          esc(r.game.title) +
          '</h3><p>' +
          esc(caption(r)) +
          ' · ' +
          new Date(r.updated).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }) +
          '</p></div><span class="minor">' +
          (r.state === 'open' ? (r.played ? '等待回应' : '轮到你') : '看结果') +
          ic('right') +
          '</span>',
        'entry',
      ),
    )
    .join('');
function person(p, status = p.status) {
  const ops =
    status === 'pending'
      ? mini('remove:' + p.id, '忽略') +
        b('friend:' + p.id, '接受', 'primary mini')
      : status === 'friend'
        ? symbol('more:' + p.id, 'menu', '查看朋友') +
          mini('versus:' + p.id, '约一局')
        : status === 'sent'
          ? mini('remove:' + p.id, '撤回申请')
          : p.id === state.me.id
            ? '你自己'
            : b('friend:' + p.id, '加好友', 'primary mini');
  return (
    '<div class="entry">' +
    avatar(p) +
    '<strong class="grow">' +
    esc(p.name) +
    '</strong>' +
    ops +
    '</div>' +
    (p.duel
      ? '<p class="match-stats">双人交手 · ' +
        p.duel.wins +
        ' 胜 ' +
        p.duel.losses +
        ' 负 ' +
        p.duel.draws +
        ' 平</p>'
      : '') +
    (status === 'friend' ? archiveList(state, p.id) : '')
  );
}
function encounter() {
  const intro = state.intro;
  if (!intro) return '';
  return (
    sub(
      intro.peer
        ? '你们都选了「' + intro.label + '」'
        : '正在找也选了「' + intro.label + '」的人',
      mini('leave', intro.peer ? '结束' : '退出'),
    ) +
    (intro.peer
      ? person(intro.peer, byId(intro.peer.id)?.status)
      : '<p>有人选中同一张图并加入后，会出现在这里。</p>')
  );
}
function people() {
  if (
    !state.intro &&
    !state.arena.invited.length &&
    !state.edges.length &&
    !state.feed.some((r) => r.state !== 'solo')
  ) {
    const code = state.me.code;
    layout(
      '<div class="inviteCard"><img src="' +
        img('know') +
        '" alt=""><h1>一起玩吧</h1><p>我的好友码</p>' +
        b('mycode', code + ic('copy'), 'mycode') +
        '<div>' +
        b('share:f/' + code, ic('group') + '面对面加朋友') +
        '</div>' +
        b('add', '输入好友码', 'minor') +
        '</div>',
      'narrow',
    );
    return;
  }
  const pending = state.edges.filter(
      (x) => x.status !== 'friend' && x.id !== state.intro?.peer?.id,
    ),
    rooms = state.feed.filter((r) => r.state !== 'solo');
  layout(
    title('朋友', b('add', ic('add') + '加朋友', 'primary')) +
      raceInvites(state) +
      encounter() +
      (pending.length
        ? sub('好友申请') + pending.map((p) => person(p)).join('')
        : '') +
      (invites().length ? sub('轮到你了') + logs(invites()) : '') +
      (friends().length || !state.intro
        ? sub('我的朋友 · ' + friends().length)
        : '') +
      (friends().length
        ? friends()
            .map((p) => person(p))
            .join('')
        : state.intro
          ? ''
          : empty(
              '用好友码或面对面扫码，加上第一个朋友。',
              b('add', '我的好友码', 'soft'),
            )) +
      (rooms.some((r) => r.played)
        ? sub('一起玩过') + logs(rooms.filter((r) => r.played))
        : ''),
    'narrow',
  );
}
function mine() {
  const m = state.me;
  const solo = state.feed.filter((r) => r.state === 'solo');
  const duels = state.feed.filter((r) => r.state !== 'solo' && r.played);
  const tabs = [
    ['', '单人挑战'],
    ...(duels.length ? [['duels', '双人挑战']] : []),
    ['works', '我的创作'],
    ['likes', '收藏'],
  ];
  const works = state.mine
    .map(
      (g) =>
        '<div class="entry my-work"><img src="' +
        img(art(g.draft)) +
        '" alt=""><div class="grow"><h3>' +
        esc(g.draft.title) +
        '</h3><p>' +
        (g.published
          ? '已发布 v' + g.version + (g.changes ? ' · 有新草稿' : '')
          : g.version
            ? '已下架 · v' + g.version
            : '私人草稿') +
        '</p>' +
        (g.published && g.changes
          ? '<p class="live-title">在线　' +
            esc(game(g.id)?.title || '') +
            '</p>'
          : '') +
        '</div>' +
        link('edit/' + g.id, '编辑', 'minor') +
        (g.published
          ? link('g/' + g.id, '开玩', 'primary mini') +
            symbol('manage:' + g.id, 'menu', '管理')
          : b('discard:' + g.id, '删除', 'minor')) +
        '</div>',
    )
    .join('');
  const likes = games().filter((g) => state.likes.includes(g.id));
  if (arg === 'works' && document.querySelector('meta[name=yipai-hall]')) {
    const published = state.mine.filter((g) => g.published).length;
    return layout(
      '<div class="row between"><h1>我的创作</h1>' +
        link('studio', ic('add') + '新玩法', 'soft') +
        '</div>' +
        (works
          ? '<p class="work-totals">已发布 ' +
            published +
            '　·　未发布 ' +
            (state.mine.length - published) +
            '</p>' +
            works
          : empty(
              '还没有作品。选个喜欢的玩法，改个规则试试。',
              link('studio', '选择模板', 'primary'),
            )) +
        '<div class="work-links">' +
        link('community', '看看大家的玩法 ›', 'minor') +
        link('mine', '单人记录与收藏 ›', 'minor') +
        '</div>',
      'narrow workshop',
    );
  }
  layout(
    '<div class="profile">' +
      avatar(m) +
      '<div class="grow"><h1>' +
      esc(m.name) +
      '</h1><p>好友码 ' +
      m.code +
      '</p><p>房间对局 ' +
      state.roomTotal +
      ' 局 · 单人挑战 ' +
      solo.length +
      ' 局</p></div>' +
      symbol('profile', 'edit', '编辑资料') +
      '</div>' +
      (document.querySelector('meta[name=yipai-hall]')
        ? '<a class="soft full" href="/mini.html#records">查看房间对局与战绩</a>'
        : b(
            'agent',
            ic('star') + '我的 Agent · ' + esc(state.agent?.name || '小拍'),
            'soft full',
          )) +
      (document.querySelector('meta[name=yipai-hall]')
        ? '<a class="minor identity" href="/mini.html#profile">我的一拍 · 登录与房间记录</a>' +
          (state.canPair && !state.cloud
            ? b('local-agent', '本机出题与高级连接', 'minor identity')
            : '')
        : state.cloud
          ? b('identity', '换设备与找回身份', 'minor identity')
          : '') +
      '<div class="tabs">' +
      tabs
        .map(([k, t]) =>
          link('mine' + (k ? '/' + k : ''), t, k === arg ? 'active' : ''),
        )
        .join('') +
      '</div>' +
      (arg === 'works'
        ? works ||
          empty(
            '给喜欢的游戏加点自己的想法。',
            link('studio', '创作玩法', 'primary'),
          )
        : arg === 'likes'
          ? likes.length
            ? cards(likes)
            : empty('玩完点爱心，就能在这里找到它。')
          : arg === 'duels' && duels.length
            ? logs(duels)
            : logs(solo) ||
              empty(
                '这里单独记录单人挑战，和朋友开的房间请看房间对局。',
                link('quick', '选择单人挑战', 'primary'),
              )),
    'narrow',
  );
}
function like(g) {
  return b(
    'like:' + g.id,
    ic('heart'),
    'iconBtn' + (state.likes.includes(g.id) ? ' liked' : ''),
    '收藏玩法',
  );
}
function instructions() {
  const g = current,
    c = g.config;
  const details = {
    story: '各自选择，等对方做完决定，就能看到你们一起写出的结局。',
    number: rules[c.rule] + '。牌面就是分值，三人同号都不得分。最高分赢。',
    know: isGuess(g)
      ? '点一张图揭晓预测。邀请朋友后，对方要先猜才能看到答案。'
      : '先选自己喜欢的，再猜对方喜欢的。两人都交卷后揭晓。',
    steps: '各自填写同一天的实际数值，数值大的人赢。只在双方提交后展示给对方。',
    clock: '点开始计时，数到 ' + c.seconds + ' 秒再点停。离目标越近越好。',
    seek: '按住画面，沿金光方向滑动。谁先摸到 ' + c.count + ' 颗星谁赢。',
    meet: '点一下你想等人的地方。两人都选完，就能看见彼此的落点。',
    fire: '按住夜空画一笔。朋友也画完，两朵烟花会一起绽放。',
  };
  const src = game(g.base);
  panel(
    g.title,
    '<p>' +
      esc(details[g.kind]) +
      '</p><p>' +
      esc(g.author || '创作预览') +
      (src ? ' · 改编自「' + esc(src.title) + '」' : '') +
      '</p>' +
      (preview || !game(g.id)
        ? b('close', '继续玩', 'primary full')
        : row(
            like(g) +
              link('create/' + g.id, ic('edit') + '改编', 'soft') +
              b('share:g/' + g.id, ic('share') + '分享玩法', 'primary'),
          )),
  );
}
function choose(to = '') {
  panel(
    to ? '选一个游戏挑战 ' + byId(to).name : '找个游戏',
    (to ? directGames(to) : '') +
      '<input type="search" placeholder="搜索游戏、作者或玩法" aria-label="搜索"><section id="matches"></section>',
  );
  const input = $('#panel input');
  input.oninput = () => {
    $('#matches').innerHTML =
      games()
        .filter((g) =>
          (g.title + g.desc + g.author).includes(input.value.trim()),
        )
        .map((g) =>
          link(
            'g/' + g.id + (to ? '/' + to : ''),
            '<img src="' +
              img(g.kind) +
              '" alt=""><div class="grow"><h3>' +
              esc(g.title) +
              '</h3><p>' +
              esc(g.desc) +
              '</p></div>' +
              ic('right'),
            'entry',
          ),
        )
        .join('') || empty('换个词找找看。');
  };
  input.oninput();
  if (!to) input.focus();
}

let toPlayer = '',
  storyRound = null;
const moreStory = () =>
  current.kind === 'story' && state.canCompose
    ? b('sequel', ic('star') + 'AI 续写', 'minor')
    : '';
async function start(g, r = null, to = '', embedded = null) {
  if (!g) throw Error('找不到这个玩法，可能已下架。');
  const card = !r && g.id === 'know' ? state.card : null;
  if (card) g = card.game;
  current = g;
  room = r;
  toPlayer = to;
  const params = r ? r.params : card ? { q: card.q } : randomRound(g),
    stamp = id(),
    epoch = serial;
  if (
    !r &&
    !card &&
    g.kind === 'know' &&
    g.config.theme === -1 &&
    params.q === previousQ
  )
    params.q = (params.q + 1) % topicCount;
  if (g.kind === 'know') previousQ = params.q;
  let label = ['know', 'meet', 'number', 'story'].includes(g.kind)
    ? '练习局 · 电脑对手'
    : '个人挑战';
  if (isGuess(g)) label = card ? card.name + ' 已经猜好了' : '选好后，让朋友猜';
  if (g.kind === 'clock' || g.kind === 'steps') label = '';
  if (to) label = '先玩，再邀请 ' + (opponent || byId(to)).name;
  let previous = r?.previous;
  if (g.kind === 'steps' && !r) {
    const entry = await request('value/' + g.config.metric);
    if (epoch !== serial) return;
    params.day = entry.day;
    previous = entry.previous;
  }
  if (r)
    label =
      r.players[0].name +
      (r.predicted ? ' 的 Agent 已经猜了' : ' 邀你一起玩') +
      (g.kind === 'number'
        ? r.capacity === 3
          ? ' · 三人局'
          : ' · 含一位电脑'
        : '');
  const submit = async (answer) => {
    const response = r
      ? await request('join', { id: r.id, answer })
      : card
        ? await request('pick', { card: card.id, answer })
        : await request('play', {
            id: g.id,
            version: g.version,
            params,
            answer,
            stamp,
          });
    if (epoch !== serial) return;
    ++serial;
    history.replaceState(null, '', '#/r/' + response.id);
    route = 'r';
    window.scrollTo(0, 0);
    arg = response.id;
    showRoom(response);
  };
  if (embedded) {
    stop();
    const controls = embedded.querySelectorAll('[data-pick]');
    controls.forEach(
      (button, own) =>
        (button.onclick = async () => {
          if (
            embedded.getAttribute('aria-busy') === 'true' ||
            !embedded.isConnected
          )
            return;
          embedded.setAttribute('aria-busy', 'true');
          try {
            await submit({ own });
          } catch (err) {
            toast(err.message);
            if (epoch === serial) embedded.removeAttribute('aria-busy');
          }
        }),
    );
    return;
  }
  play(g, params, submit, {
    label,
    opponent: r?.players[0].name,
    previous,
    targetMs: r?.targetMs,
  });
  if (r && isGuess(g) && state.agent) {
    $('.blind').insertAdjacentHTML(
      'beforeend',
      b(
        r.delegated ? 'recall' : 'delegate',
        r.delegated
          ? '等待 ' + esc(state.agent.name) + ' 接题 · 撤回委托'
          : '让 ' + esc(state.agent.name) + ' 替我猜',
        'minor',
      ),
    );
  }
}
function showRoom(r) {
  if (r.state === 'done' && r.owner === state.me.id) {
    const key = 'yp-seen-' + state.me.id;
    localStorage.setItem(
      key,
      Math.max(r.updated, Number(localStorage.getItem(key) || 0)),
    );
  }
  room = r;
  current = r.game;
  const uid = state.me.id,
    owner = r.owner === uid,
    g = r.game;
  if (!r.played) {
    return start(g, r);
  }
  if (r.state === 'open') {
    stop();
    const n = r.capacity - r.players.length;
    const canLink = owner && !r.recipient;
    const names =
      r.players
        .map((p) => '<div>' + avatar(p) + '<p>' + esc(who(p)) + '</p></div>')
        .join('') +
      Array.from(
        { length: n },
        () =>
          '<div><i>?</i><p>' +
          esc(r.recipient?.name || '待加入') +
          '</p></div>',
      ).join('');
    layout(
      '<div class="waiting"><img class="waitcover" alt="" src="' +
        img(g.kind) +
        '"><h1>' +
        esc(g.title) +
        '</h1><p>' +
        (r.recipient
          ? '等 ' + esc(r.recipient.name) + ' 接招'
          : '还差 ' + n + ' 人揭晓') +
        '，完成后自动更新。</p><div class="players">' +
        names +
        '</div>' +
        (canLink ? b('share:r/' + r.id, ic('share') + '邀请朋友') : '') +
        link('friends', '查看好友局', 'soft') +
        (owner ? b('cancel', '撤回本局', 'minor') : '') +
        '</div>',
      'narrow',
    );
    return;
  }
  if (g.kind === 'clock' || isGuess(g) || g.kind === 'steps') {
    storyRound = r;
    const done = r.state === 'done',
      guess = isGuess(g);
    const stranger = done && r.players.some((p) => p.id !== uid && !byId(p.id));
    const target = toPlayer && (opponent || byId(toPlayer));
    const send = target
      ? b(
          'invite:' + toPlayer,
          (guess ? '请' : '邀请 ') + esc(target.name) + (guess ? '猜' : ''),
          'primary',
        )
      : b(
          'challenge',
          ic('share') +
            (guess
              ? r.predicted
                ? '请朋友和 Agent 比一比'
                : '请朋友猜'
              : '挑战朋友'),
          'primary',
        );
    const replay = guess
      ? '换一题'
      : g.kind === 'steps'
        ? '修改数值'
        : '再试一次';
    const main = done
      ? b(
          'rematch',
          guess
            ? owner
              ? '再出一题'
              : '换你出题'
            : g.kind === 'steps'
              ? '再开一局'
              : '再比一次',
        )
      : send;
    const more = done
      ? (!guess ? b('challenge', '挑战朋友', 'minor') : '') +
        (stranger ? b('connect', '加为好友', 'minor') : '')
      : b('pass', '递给朋友', 'minor') + b('replay', replay, 'minor');
    const meet =
      r.canMeet && !state.intro
        ? b('seek', '找同好', 'minor')
        : r.canMeet
          ? link('friends', '查看同好', 'minor')
          : '';

    result(
      r,
      uid,
      '<div class="directActions">' + main + row(more + meet) + '</div>',
    );
    return;
  }
  const main =
    toPlayer && byId(toPlayer) && r.state === 'solo'
      ? b('invite:' + toPlayer, ic('send') + '邀请 ' + esc(byId(toPlayer).name))
      : b(
          'challenge',
          ic('share') +
            (g.kind === 'fire'
              ? '邀朋友一起画'
              : g.kind === 'meet'
                ? '和朋友碰面'
                : '挑战朋友'),
        );
  const extra = r.players.filter((p) => !p.bot && p.id !== uid && !byId(p.id));
  const pass =
    r.state === 'solo' ? b('pass', ic('group') + '递给朋友', 'glass') : '';
  storyRound = r;
  const controls =
    row(main + pass) +
    row(
      (game(g.id)
        ? b('replay', ic('swap') + '再来', 'minor') + moreStory()
        : '') + (extra.length ? b('connect', '加为好友', 'minor') : ''),
    );
  result(r, uid, controls);
}
function challenge() {
  const num = current.kind === 'number';
  panel(
    '邀请朋友',
    '<p>沿用你这局的答案，等对方玩完再揭晓。' +
      (num ? '双人局会加入一位电脑。' : '') +
      '</p>' +
      b('invite:link', ic('share') + '生成双人邀请', 'primary full') +
      (num
        ? b('invite:three', ic('group') + '三位真人一起玩', 'soft full')
        : '') +
      (friends().length
        ? sub('直接邀请') +
          friends()
            .map(
              (p) =>
                '<div class="entry">' +
                avatar(p) +
                '<strong class="grow">' +
                esc(p.name) +
                '</strong>' +
                mini('invite:' + p.id, '邀请') +
                '</div>',
            )
            .join('')
        : ''),
  );
}
async function cloudInvite(params) {
  const epoch = serial;
  const ready = await request('race/share', params);
  if (epoch !== serial) return;
  close();
  race = ready.race;
  state.me.name = race.owner.name;
  if (params.create?.connectCode) state.agent = (await request('boot')).agent;
  if (route !== 'race' || arg !== race.id) {
    history.pushState(null, '', '#/race/' + race.id);
    route = 'race';
    arg = race.id;
    window.scrollTo(0, 0);
  }
  layout(racePage(state, race, returnTo), 'arena raceView');
  return share('entry/' + race.access, false, ready);
}
async function share(path, wifi = false, ready) {
  const epoch = serial;
  const data = await offerLink(path, wifi, room, () => epoch === serial, ready);
  if (data && epoch === serial) shareData = data;
}
// Keep unfinished fields, including temporarily invalid numbers, while
// comparing templates in this editor. Never persist them to another account.
const templateEdits = new Map();
let pendingSequel,
  unsavedRules = false;
async function navigate() {
  unsavedRules = false;
  const sequel = pendingSequel;
  pendingSequel = null;
  const epoch = ++serial,
    old = route;
  const [u, v, w] = location.hash.slice(2).split('/');
  const sameRace = old === 'race' && u === old && v === arg;
  if (!sameRace && !['r', 'g', 'studio', 'create', 'edit'].includes(old))
    returnTo = (old || '') + (arg ? '/' + arg : '');
  route = u || '';
  replyTo = '';
  opponent = null;
  arg = v || '';
  room = null;
  race = null;
  current = null;
  preview = false;
  toPlayer = '';
  close();
  stop();
  $('#toast').hidden = true;
  window.scrollTo(0, 0);
  try {
    const combined =
      ['race', 'entry'].includes(route) && /^[0-9a-f]{32}$/.test(arg);
    const data = await request(
      'boot',
      undefined,
      combined ? { 'X-Yipai-Page': route + '/' + arg } : undefined,
    );
    if (epoch !== serial) return;
    state = data;
    if (['', 'quick', 'official', 'community'].includes(route)) discover();
    else if (route === 'connect') {
      layout(reportsPage(state), 'arena raceView');
      agentPage(state);
    } else if (route === 'demo') demoPage(layout);
    else if (route === 'race') {
      const loaded =
        data.initial || (await request('race/' + encodeURIComponent(arg)));
      if (epoch !== serial) return;
      race = loaded;
      layout(racePage(state, race, returnTo), 'arena raceView');
    } else if (route === 'entry') {
      const info =
        data.initial || (await request('entry/' + encodeURIComponent(arg)));
      if (epoch !== serial) return;
      if (info.joined) return go('race/' + info.id);
      layout(landing(info, state), 'arena raceView');
    } else if (route === 'archive') {
      const active = state.arena.live.filter((r) => r.week);
      layout(
        title('七天赛与往期排名') +
          link('', '进入比赛大厅', 'soft full') +
          (active.length
            ? sub('进行中') +
              active
                .map((r) =>
                  link(
                    'race/' + r.id,
                    esc(r.spec.title) + ' · 查看排名',
                    'entry',
                  ),
                )
                .join('')
            : '') +
          sub('往期排名') +
          (archiveList(state) ||
            empty('还没有已结算的七天赛。结算后，排名会保留在这里。')),
        'narrow',
      );
    } else if (route === 'reports') {
      layout(reportsPage(state), 'arena raceView');
      if (data.arena.reports.some((x) => !x.seen))
        await request('race/read', {});
    } else if (route === 'create' && !arg)
      layout(createPage(), 'arena raceView');
    else if (route === 'friends') people();
    else if (route === 'mine') mine();
    else if (route === 'g')
      await start(game(arg), null, byId(w)?.status === 'friend' ? w : '');
    else if (route === 'r') {
      const r = await request('room/' + encodeURIComponent(arg));
      if (epoch === serial) await showRoom(r);
    } else if (route === 'f') {
      const p = await request('person/' + encodeURIComponent(arg));
      if (epoch !== serial) return;
      people();
      panel('加朋友', person(p, byId(p.id)?.status));
    } else if (route === 'studio' || route === 'create' || route === 'edit') {
      templateEdits.clear();
      const existing =
        route === 'edit' ? state.mine.find((g) => g.id === arg) : null;
      if (route === 'edit' && !existing) throw Error('找不到你的草稿');
      const source = existing ? game(existing.base) : game(arg) || base('know');
      const def = structuredClone(existing?.draft || source);
      if (!existing)
        def.title = arg
          ? def.title.slice(0, 12) + ' · 改编'
          : '我的' + def.title;
      editing = {
        definition: def,
        base: existing ? existing.base : arg ? source.id : null,
        id: existing?.id,
        expectedModified: existing?.modified,
      };
      details = true;
      renderEditor();
      if (state.job && state.job.state !== 'working')
        await acceptJob(
          route === 'create' && !!sequel && sequel === state.job.ticket,
        );
    } else throw Error('没有这个页面');
  } catch (e) {
    app.innerHTML =
      '<main class="wrap narrow">' +
      empty(
        e.message,
        link('', '回大厅', 'primary') + b('retry', '重新加载', 'soft'),
      ) +
      '</main>';
  }
}
let details = false,
  checking = false;
const renderEditor = () => {
  preview = false;
  stop();
  const { job, canCompose } = state,
    g = editing.definition;
  if (job?.state === 'working') {
    layout(
      '<div class="composing"><div class="orbit"><img src="art/logo.svg"></div><h2>正在写这局游戏</h2><p>做好会自动试玩。离开页面也会存进草稿。</p>' +
        b('halt', '停止创作', 'minor') +
        '</div>',
      'narrow',
    );
    return;
  }
  if (details || !canCompose)
    layout(
      editor(editing, game(editing.base), canCompose, state.localWriter),
      'narrow studio',
    );
  else {
    const origin = editing.id ? g : game(editing.base),
      remix = !!origin;
    layout(
      '<div class="compose">' +
        (remix
          ? '<div class="seed"><img src="' +
            img(art(origin)) +
            '"><strong>' +
            esc(origin.title) +
            '</strong></div>'
          : '') +
        '<h1>' +
        (remix ? '想怎么玩出新花样？' : '想和朋友玩什么？') +
        '</h1><div class="composer"><textarea rows="3" maxlength="800" aria-label="玩法想法" placeholder="' +
        (remix
          ? '比如，换个结局，让输的人赢回来'
          : '比如，猜我周末想去海边还是山里') +
        '" id="idea"></textarea><div class="row between"><small>使用本机 Codex 额度</small>' +
        b('compose', ic('start') + '生成试玩', 'primary') +
        '</div></div>' +
        '<div class="row between">' +
        b('manual', remix ? '自己改规则' : '从现成玩法改编', 'minor') +
        (editing.id ? b('preview', ic('start') + '试玩草稿', 'minor') : '') +
        '</div></div>',
      'narrow',
    );
    const box = $('#idea');
    box.value = sessionStorage.getItem('idea' + location.hash) || '';
    box.oninput = () =>
      sessionStorage.setItem('idea' + location.hash, box.value);
    box.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) {
        e.preventDefault();
        $('[data-a=compose]').click();
      }
    };
    box.focus({ preventScroll: true });
  }
};
async function checkJob() {
  if (
    checking ||
    !['studio', 'create', 'edit'].includes(route) ||
    preview ||
    state?.job?.state !== 'working'
  )
    return;
  checking = true;
  const ep = serial;
  try {
    const data = await request('boot');
    if (ep !== serial || state.job?.state !== 'working') return;
    state = data;
    if (!data.job) {
      renderEditor();
      toast('创作服务已重启，请重新生成');
      return;
    }
    if (data.job.state !== 'working') await acceptJob();
  } catch (e) {
    toast(e.message);
  } finally {
    checking = false;
  }
}
setInterval(checkJob, 1200);
async function acceptJob(autoplay = true) {
  const ep = serial;
  const res = state.job;
  if (!res || res.state === 'working') return;
  await request('received', { ticket: res.ticket });
  if (ep !== serial || state.job !== res) return;
  state.job = null;
  if (res.state === 'error') {
    renderEditor();
    toast(res.message);
    return;
  }
  const d = state.mine.find((x) => x.id === res.id);
  if (!d) return;
  // Returning to a different document must never switch its publication target.
  if (!autoplay || (editing.id && editing.id !== d.id)) {
    toast('生成完成，已保存到「我的创作」');
    if (autoplay) renderEditor();
    return;
  }
  sessionStorage.removeItem('idea' + location.hash);
  editing = {
    definition: d.draft,
    id: d.id,
    base: d.base,
    expectedModified: d.modified,
  };
  route = 'edit';
  arg = d.id;
  history.replaceState(null, '', '#/edit/' + arg);
  details = false;
  testPlay(d.draft);
}
function testPlay(definition = $('.form') ? read() : editing.definition) {
  const g = (editing.definition = definition),
    p = randomRound(g);
  current = g;
  preview = true;
  window.scrollTo(0, 0);
  play(
    g,
    p,
    (a) =>
      result(
        previewRound(g, p, state.me, a),
        state.me.id,
        row(b('previewBack', '再改改', 'glass') + b('publish', '发布玩法')),
      ),
    { label: '创作预览', exit: 'previewBack' },
  );
}
async function act(a, x, btn) {
  if (a.startsWith('race-'))
    return raceAction(a.slice(5), x, {
      state,
      r: race,
      refresh: navigate,
      share,
      cloudInvite,
      arg,
      route,
    });
  switch (a) {
    case 'close':
      return close();
    case 'retry':
      return navigate();
    case 'exit':
      return go(returnTo);
    case 'search':
      return choose();
    case 'versus':
      return choose(x);
    case 'instructions':
      return instructions();
    case 'pass': {
      const original = room;
      const first = {
        ...room.players.find((p) => p.id === state.me.id),
        name: '先手',
      };
      const third =
        current.kind === 'number'
          ? room.players.filter((p) => p.bot).slice(0, 1)
          : [];
      play(
        current,
        room.params,
        (answer) => {
          const second = { id: 'guest', name: '后手', answer };
          storyRound = {
            ...original,
            state: 'pass',
            players: [first, second, ...third],
          };
          result(
            storyRound,
            'both',
            row(b('again', '再来一局') + link('', '回大厅', 'glass')) +
              row(moreStory() + b('exitPass', '个人成绩', 'minor')),
          );
        },
        {
          label: '轮到第二位朋友了',
          exit: 'exitPass',
          opponent: '先手',
          targetMs: first.answer.ms,
        },
      );
      return;
    }
    case 'sequel': {
      const cfg = current.config;
      const [i, j] = storyRound.players.map((p) => ending(cfg, p.answer.steps));
      const end = cfg.payoffs[i * cfg.endings.length + j];
      const idea =
        '接着这个双人 story 游戏已经发生的结局，写下一集。两人的行动是' +
        cfg.endings[i] +
        '和' +
        cfg.endings[j] +
        '。刚才的结果是' +
        end.title +
        '，' +
        end.text +
        '。从这个结果直接开场，提出一个出乎意料的全新难题。写四种可玩的新结局和一个新标题。';
      const ep = serial;
      const next = await request('compose', {
        idea,
        base: current.id,
        source: current,
      });
      if (ep !== serial) return;
      pendingSequel = next.ticket;
      return go('create/' + current.id);
    }
    case 'exitPass':
      return showRoom(room);
    case 'again': {
      const params = randomRound(current);
      play(
        current,
        params,
        (first) => {
          play(
            current,
            params,
            (second) => {
              storyRound = {
                ...room,
                params,
                state: 'pass',
                players: [
                  { id: 'first', name: '先手', answer: first },
                  { id: 'guest', name: '后手', answer: second },
                  ...previewRound(
                    current,
                    params,
                    state.me,
                    first,
                  ).players.slice(2),
                ],
              };
              result(
                storyRound,
                'both',
                row(b('again', '再来一局') + link('', '回大厅', 'glass')) +
                  row(moreStory()),
              );
            },
            {
              label: '轮到第二位朋友了',
              exit: 'exitPass',
              opponent: '先手',
              targetMs: first.ms,
            },
          );
        },
        { label: '第一位先玩，再递给朋友', exit: 'exitPass' },
      );
      return;
    }
    case 'local-agent':
      return agentPage(state);
    case 'agent':
      if (document.querySelector('meta[name=yipai-hall]')) {
        location.href = '/mini.html#connect';
        return;
      }
    case 'setup-agent':
    case 'manual-device':
    case 'confirm-device':
    case 'pair':
    case 'key':
    case 'unpair':
    case 'prepare':
      return agentAction(
        a,
        state,
        navigate,
        () => (route === 'quick' ? navigate() : go('quick')),
        btn,
      );
    case 'seek': {
      const label = topic(room.game, room.params.q).labels[
        room.players[0].answer.own
      ];
      return panel(
        '也有人选了「' + label + '」吗？',
        '<p>让小拍帮你找一位做出同样选择的人。双方都参加后，只互相展示昵称、头像和这次共同的选择。你可以在朋友页退出。</p>' +
          b('joinSearch', '找同好', 'primary full'),
      );
    }
    case 'joinSearch':
      await request('seek', { id: room.id });
      close();
      return go('friends');
    case 'leave':
      await request('leave', {});
      return navigate();
    case 'recall':
    case 'delegate': {
      const rid = room.id;
      await request('delegate', { id: rid, cancel: a === 'recall' });
      if (room?.id === rid) {
        await navigate();
        if (a === 'delegate') toast('已放入 Agent 待办，请让它查看一拍。');
      }
      return;
    }
    case 'rematch': {
      opponent = room.players.find((p) => p.id !== state.me.id && !p.bot);
      replyTo = room.id;
      state = await request('boot');
      const g = game(current.id);
      if (!g) throw Error('玩法已下架');
      return start(g, null, opponent.id);
    }
    case 'challenge':
      return !friends().length && current.kind !== 'number'
        ? act('invite', 'link', btn)
        : challenge();
    case 'connect':
      return panel(
        '加为好友',
        room.players
          .filter((p) => !p.bot && p.id !== state.me.id)
          .map((p) => person(p, byId(p.id)?.status))
          .join(''),
      );
    case 'replay':
      if (replyTo && opponent) {
        state = await request('boot');
        return start(game(current.id), null, opponent.id);
      }
      return go('g/' + current.id + (toPlayer ? '/' + toPlayer : ''));
    case 'invite': {
      const via = ['link', 'three'].includes(x);
      const r = await request('invite', {
        id: room.id,
        to: via ? null : x,
        three: x === 'three',
        replyTo,
        stamp: (btn.dataset.stamp ??= id()),
      });
      close();
      history.pushState(null, '', '#/r/' + r.id);
      route = 'r';
      arg = r.id;
      showRoom(r);
      return via ? share('r/' + r.id) : toast('邀请已送到对方的「朋友」页');
    }
    case 'share':
    case 'wifi':
      return share(x, a === 'wifi');
    case 'copy':
      return copy(shareData.url);
    case 'native':
      return navigator.share(shareData);
    case 'cancel':
      return panel(
        '撤回这局？',
        '<p>已发出的链接也会失效。</p>' +
          b('confirmCancel', '确认撤回', 'soft full'),
      );
    case 'confirmCancel':
      await request('cancel', { id: room.id });
      return go('friends');
    case 'like': {
      const on = !state.likes.includes(x);
      await request('like', { id: x, on });
      if (on) state.likes.push(x);
      else state.likes = state.likes.filter((i) => i !== x);
      document
        .querySelectorAll('[data-a="like:' + x + '"]')
        .forEach((el) => el.classList.toggle('liked', on));
      return toast(on ? '已加入我的收藏' : '已取消收藏');
    }
    case 'identity':
      if (document.querySelector('meta[name=yipai-hall]'))
        return location.assign('/mini.html#login');
      return panel(
        '换设备与找回身份',
        '<p>好友和比赛保存在云端，当前浏览器记住你的身份。换设备或清除网站数据前，请先保存找回码。</p>' +
          '<p>生成新码后旧码失效。找回码只能使用一次，使用后所有原设备都会退出。</p>' +
          b('issue-code', '生成新找回码', 'primary full') +
          b('redeem-panel', '已有找回码', 'soft full'),
      );
    case 'issue-code': {
      const { code, receipt } = await request('recovery', {});
      panel(
        '保存到密码管理器',
        '<p>持有码的人可以登录你的身份。请勿分享，也不要发给 Agent。</p><input readonly type="password" autocomplete="off" id="recovery" aria-label="找回码">' +
          b('copy-code', '复制找回码', 'primary full') +
          b('saved-recovery', '已保存，返回', 'soft full'),
      );
      $('#recovery').value = code;
      $('#recovery').dataset.receipt = receipt;
      return;
    }
    case 'saved-recovery': {
      const field = $('#recovery');
      await request('account', {
        op: 'saved-backup',
        player: state.me.id,
        receipt: field.dataset.receipt,
      });
      if (field.isConnected) close();
      return;
    }
    case 'copy-code':
      return copy($('#recovery').value);
    case 'redeem-panel':
      return panel(
        '用找回码登录',
        '<p>登录后将切换身份。所有原设备都会退出，当前访客的比赛不会合并。先保存要保留的身份。</p><input type="password" autocomplete="off" id="recovery" placeholder="粘贴找回码" aria-label="找回码">' +
          b('redeem-code', '确认切换', 'primary full'),
      );
    case 'redeem-code':
      await request('recover', { code: $('#recovery').value });
      return location.replace('/#/');
    case 'profile': {
      const m = state.me;
      panel(
        '编辑资料',
        '<div class="faces">' +
          avatars
            .map(
              (_, i) =>
                '<label><input type="radio" name="ava" value="' +
                i +
                '" ' +
                (m.avatar === i ? 'checked' : '') +
                '>' +
                avatar({ avatar: i }) +
                '</label>',
            )
            .join('') +
          '</div><input id="name" aria-label="昵称" maxlength="12" value="' +
          esc(m.name) +
          '"><p>' +
          (state.cloud
            ? '好友和参赛者会看到你的昵称。换设备前请先保存找回码。'
            : '访客身份保存在当前浏览器。清除网站数据会失去访问权。') +
          '</p>' +
          b('update', '保存', 'primary full'),
      );
      return;
    }
    case 'update':
      await request('profile', {
        name: $('#name').value,
        avatar: +$('#panel input:checked').value,
      });
      return navigate();
    case 'add':
      return panel(
        '添加朋友',
        '<p>我的好友码</p><h1>' +
          state.me.code +
          '</h1>' +
          row(
            mini('mycode', '复制好友码') +
              mini('share:f/' + state.me.code, '扫码加好友'),
          ) +
          '<input id="code" maxlength="9" placeholder="输入对方的好友码">' +
          b('friend', '发送申请', 'primary full'),
      );
    case 'mycode':
      return copy(state.me.code);
    case 'more':
      return panel(
        byId(x).name,
        b('versus:' + x, '约一局', 'primary full') +
          b('remove:' + x, '解除好友关系', 'soft full'),
      );
    case 'remove':
    case 'friend':
      await request('friend', {
        id: x,
        code: x ? undefined : $('#code').value.trim(),
        remove: a === 'remove',
      });
      if (route === 'f') go('friends');
      else await navigate();
      return toast(
        a === 'remove'
          ? '已移除'
          : byId(x)?.status === 'friend'
            ? '已成为朋友'
            : '好友申请已更新',
      );
    case 'manage': {
      const g = game(x);
      if (!g || g.owner !== state.me.id) return;
      return panel(
        '管理玩法',
        '<p class="published-title">' +
          esc(g.title) +
          ' · v' +
          g.version +
          '</p>' +
          '<p>所有版本的单人及好友挑战累计 ' +
          (state.hot[x] || 0) +
          ' 局。</p>' +
          (document.querySelector('meta[name=yipai-hall]')
            ? '<a href="/mini.html#records" class="minor">房间对局单独统计 · 查看记录 ›</a>'
            : '<p>房间对局单独统计。</p>') +
          b('share:g/' + x, '分享玩法', 'primary full') +
          b('hide:' + x, '下架并保留草稿', 'soft full'),
      );
    }
    case 'discard': {
      const entry = state.mine.find((g) => g.id === x);
      if (!entry || entry.published) return;
      return panel(
        '删除草稿？',
        '<p>「' +
          esc(entry.draft.title) +
          '」删除后无法恢复。已经玩过的对局会保留。</p>' +
          row(
            b('close', '取消', 'soft') + b('erase:' + x, '删除草稿', 'primary'),
          ),
      );
    }
    case 'erase': {
      const entry = state.mine.find((g) => g.id === x);
      if (!entry || entry.published) return;
      await request('delete-draft', {
        id: x,
        modified: entry.modified,
        draft: entry.draft,
      });
      await navigate();
      return toast('已删除草稿');
    }
    case 'hide': {
      const entry = state.mine.find((g) => g.id === x);
      if (!entry?.published) return;
      const published = state.list.find((g) => g.id === x);
      return panel(
        '下架「' + (published?.title || entry.draft.title) + '」？',
        '<p>大厅将不再展示，不能再开新局。已开局的朋友仍可玩完，成绩和私人草稿都会保留。</p>' +
          row(
            b('close', '取消', 'soft') +
              b('confirm-hide:' + x, '确认下架', 'primary'),
          ),
      );
    }
    case 'confirm-hide':
      await request('hide', {
        id: x,
        expectedModified: state.mine.find((g) => g.id === x)?.modified,
      });
      return navigate();
    case 'manual':
      details = true;
      return renderEditor();
    case 'smart':
      editing.definition = read();
      details = false;
      return renderEditor();
    case 'compose': {
      const idea = $('#idea').value.trim();
      if (!idea) {
        $('#idea').focus();
        return toast('写一句想法就好');
      }
      const ep = serial;
      const job = await request('compose', {
        idea,
        source: editing.base || editing.id ? editing.definition : null,
        base: editing.base,
        id: editing.id,
        expectedModified: editing.expectedModified,
      });
      if (ep === serial) {
        state.job = job;
        renderEditor();
      }
      return;
    }
    case 'halt': {
      const ep = serial;
      await request('stop', { ticket: state.job?.ticket });
      if (ep !== serial) return;
      state.job = null;
      return renderEditor();
    }
    case 'preview':
      return testPlay();
    case 'previewBack':
      return renderEditor();
    case 'template': {
      const g = base(x);
      const form = $('.studio .form');
      if (!form || editing.id || g.kind === editing.definition.kind) return;
      const fields = [...form.querySelectorAll('input,select,textarea')];
      templateEdits.set(editing.definition.kind, {
        editing,
        fields: fields.map((el) => [el.id, el.value, el.dataset.suggestion]),
      });
      const saved = templateEdits.get(g.kind);
      editing = saved?.editing || {
        definition: { ...structuredClone(g), title: '我的' + g.title },
        base: x,
      };
      renderEditor();
      if (saved)
        for (const [id, value, suggestion] of saved.fields) {
          const el = document.getElementById(id);
          if (!el) continue;
          el.value = value;
          if (id === 'theme' || id === 'title')
            el.dispatchEvent(
              new Event(id === 'theme' ? 'change' : 'input', { bubbles: true }),
            );
          if (suggestion) el.dataset.suggestion = suggestion;
        }
      $('.templates .selected')?.focus({ preventScroll: true });
      return;
    }
    case 'import':
      return aiPanel($('.form') ? read() : editing.definition);
    case 'prompt':
      return copy(aiPrompt());
    case 'apply': {
      const d = importAI();
      if (d.kind !== editing.definition.kind) {
        if (editing.id) throw Error('编辑已有作品时，请保持原玩法类型');
        editing.base = d.kind;
      }
      editing.definition = d;
      unsavedRules = true;
      close();
      return renderEditor();
    }
    case 'save-copy':
    case 'save':
    case 'publish': {
      const ep = serial;
      const definition = preview || !$('.form') ? editing.definition : read();
      // Playtesting renders a player section in place of the editor's main.
      const editorPane = $('main, section.player') || app;
      const label = [...btn.childNodes];
      editorPane.inert = true;
      editorPane.setAttribute('aria-busy', 'true');
      btn.textContent = a === 'publish' ? '发布中…' : '保存中…';
      try {
        await request('save', {
          ...(a === 'save-copy' ? {} : editing),
          definition,
          publish: a === 'publish',
        });
      } catch (error) {
        if (ep !== serial) return;
        if (error.status !== 409 || !editing.id) throw error;
        const missing = error.message === '原草稿已删除';
        return panel(
          missing ? '原草稿已删除' : '这份作品已有修改',
          '<p>' +
            (missing ? '当前内容还在。' : '原作品保留了最新内容。') +
            '这次的修改可以另存为一份私人草稿。</p>' +
            row(
              b('close', '继续编辑', 'soft') +
                b('save-copy', '另存草稿', 'primary'),
            ),
        );
      } finally {
        editorPane.inert = false;
        editorPane.removeAttribute('aria-busy');
        btn.replaceChildren(...label);
      }
      if (ep !== serial) return;
      unsavedRules = false;
      close();
      go(a === 'publish' ? 'community' : 'mine/works');
      return;
    }
  }
}
function leaveEditor(proceed) {
  const epoch = serial;
  panel(
    '离开创作页？',
    '<p>离开会丢失未保存的规则。</p>' +
      row(
        b('close', '继续编辑', 'soft') +
          '<button type="button" class="primary" id="leave-editor">放弃修改</button>',
      ),
  );
  $('#leave-editor').onclick = () => {
    if (serial !== epoch) return close();
    unsavedRules = false;
    close();
    proceed();
  };
}
document.addEventListener('click', async (e) => {
  const link = e.target.closest('a');
  if (
    link?.closest('.top') &&
    unsavedRules &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey
  ) {
    e.preventDefault();
    return leaveEditor(() => location.assign(link.href));
  }
  if (link) close();
  const btn = e.target.closest('[data-a]');
  if (!btn || btn.disabled) return;
  const [a, x] = btn.dataset.a.split(':');
  btn.disabled = true;
  try {
    await act(a, x, btn);
  } catch (err) {
    if (err.name !== 'AbortError') toast(err.message);
  } finally {
    btn.disabled = false;
  }
});
document.addEventListener('input', (e) => {
  if (e.isTrusted && e.target.closest('.studio .form')) unsavedRules = true;
});
window.addEventListener('yipai-session-ended', () => {
  unsavedRules = false;
});
window.addEventListener('beforeunload', (event) => {
  if (!unsavedRules) return;
  event.preventDefault();
  event.returnValue = true;
});
window.onhashchange = (event) => {
  if (!unsavedRules) return navigate();
  history.pushState(history.state, '', event.oldURL);
  leaveEditor(() => history.back());
};
let updating = false;
setInterval(async () => {
  if (updating || document.hidden || !state || modal.open || preview) return;
  const epoch = serial;
  updating = true;
  try {
    if ($('.timepad.held') || $('.featured[aria-busy=true]')) return;
    if (
      route === 'r' &&
      room?.state === 'open' &&
      (room.played || room.delegated)
    ) {
      const r = await request('room/' + room.id);
      if (
        epoch === serial &&
        room &&
        (r.state !== room.state ||
          r.updated !== room.updated ||
          r.delegated !== room.delegated)
      )
        showRoom(r);
    } else if (route === 'race' && race) {
      const data = await request('boot', undefined, {
        'X-Yipai-Page': 'race/' + arg,
      });
      const next = data.initial;
      if (
        epoch === serial &&
        !modal.open &&
        (JSON.stringify(next) !== JSON.stringify(race) ||
          data.arena.clock.day !== state.arena.clock.day ||
          JSON.stringify(data.arena.reports) !==
            JSON.stringify(state.arena.reports))
      ) {
        state = data;
        race = next;
        layout(racePage(state, race, returnTo), 'arena raceView');
      }
    } else if (
      ['friends', '', 'quick', 'community', 'mine', 'reports'].includes(route)
    ) {
      const data = await request('boot');
      if (
        epoch === serial &&
        !modal.open &&
        !$('.timepad.held') &&
        !$('.featured[aria-busy=true]') &&
        JSON.stringify(state) !== JSON.stringify(data)
      ) {
        state = data;
        if (route === 'friends') people();
        else if (route === 'reports')
          layout(reportsPage(state), 'arena raceView');
        else if (route === 'mine') mine();
        else discover();
      }
    }
  } catch (e) {
    if (route === 'r' && e.message.includes('撤回')) navigate();
  } finally {
    updating = false;
  }
}, 3000);
if (
  document.querySelector('meta[name=yipai-hall]') &&
  (!location.hash ||
    (location.hash === '#/connect' &&
      document.querySelector('meta[name=yipai-hall]').content === 'yes')) &&
  location.pathname === '/'
)
  location.replace('/mini.html' + (location.hash ? '#connect' : ''));
else navigate();

// Secondary pages keep room invitations within reach without resetting an editor.
if (document.querySelector('meta[name=yipai-hall]')) {
  let lastField;
  document.addEventListener('focusin', (event) => {
    if (event.target.closest('#room-inbox')) return;
    lastField = event.target.matches('input,textarea,select')
      ? event.target
      : null;
  });
  let inboxTimer,
    watching = false;
  const updateInbox = async () => {
    const target = $('#room-inbox');
    if (target && !document.hidden && navigator.onLine) {
      try {
        if (!watching) {
          watching = true;
          watchInvites(updateInbox);
        }
        const data = await request('hall', { op: 'inbox' });
        const invite = data.invites[0];
        if (
          target.isConnected &&
          !target.dataset.busy &&
          (target.dataset.key || '') !==
            (invite
              ? JSON.stringify([invite.id, invite.title, invite.owner.name])
              : '')
        ) {
          target.dataset.key = invite
            ? JSON.stringify([invite.id, invite.title, invite.owner.name])
            : '';
          target.hidden = !invite;
          const preserve = [
            'r',
            'g',
            'race',
            'entry',
            'friends',
            'f',
            'connect',
            'create',
            'studio',
            'edit',
          ].includes(route);
          if (!invite) target.replaceChildren();
          else {
            const info =
              '<span class="room-sender"><b>' +
              esc(invite.owner.name) +
              ' 邀你玩</b><span>' +
              esc(invite.title) +
              '</span></span>';
            const see =
              '<button type="button" data-join aria-label="在新标签页加入房间">加入 ↗</button>';
            target.innerHTML =
              '<div class="room-alert">' +
              info +
              (preserve
                ? see
                : '<button type="button" data-join>加入</button>') +
              '<button type="button" data-decline>忽略</button></div>';
            target.onclick = async (event) => {
              const button = event.target.closest('button');
              if (!button || target.dataset.busy || !target.contains(button))
                return;
              const join = button.hasAttribute('data-join');
              const restore = lastField;
              const popup =
                preserve && join ? window.open('about:blank', '_blank') : null;
              if (preserve && join && !popup) {
                button.outerHTML =
                  '<a target="_blank" rel="noopener" href="/mini.html#join=' +
                  encodeURIComponent(invite.id) +
                  '">查看邀请 ↗</a>';
                return toast('无法打开新标签页，当前内容已保留');
              }
              if (popup) {
                popup.opener = null;
                popup.document.title = '一拍';
                popup.document.body.style.cssText =
                  'background:#080f23;color:#f7f8ff;font:18px system-ui;display:grid;place-content:center;min-height:90vh';
                popup.document.body.textContent = '正在加入房间…';
              }
              target.dataset.busy = 'yes';
              target
                .querySelectorAll('button')
                .forEach((el) => (el.disabled = true));
              try {
                const data = await request('hall', {
                  op: join ? 'enter' : 'decline',
                  id: invite.id,
                });
                if (join && data.room?.id === invite.id) {
                  const url =
                    '/mini.html#room=' + encodeURIComponent(invite.id);
                  if (popup && !popup.closed)
                    popup.location.replace(new URL(url, location.href).href);
                  else if (!preserve && target.isConnected) location.href = url;
                  else toast('已加入，可从大厅回到房间');
                } else {
                  popup?.close();
                  if (target.isConnected)
                    toast(join ? '邀请已失效' : '已忽略邀请');
                }
                target.hidden = true;
                target.dataset.key = '';
                target.replaceChildren();
                if (
                  restore?.isConnected &&
                  document.activeElement === document.body
                )
                  restore.focus({ preventScroll: true });
              } catch (err) {
                popup?.close();
                if (target.isConnected) toast(err.message);
              } finally {
                delete target.dataset.busy;
                target
                  .querySelectorAll('button')
                  .forEach((el) => (el.disabled = false));
              }
            };
          }
        }
      } catch {
        /* Retry quietly without interrupting the current task. */
      }
    }
    clearTimeout(inboxTimer);
    inboxTimer = setTimeout(updateInbox, 3000);
  };
  inboxTimer = setTimeout(updateInbox, 700);
}
