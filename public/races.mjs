import {
  weekBar,
  headline,
  context,
  renewal,
  archiveList,
  messages,
  modeLabel,
  rule,
  delegation,
} from './week.mjs';
import {
  esc,
  b,
  link,
  ic,
  avatar,
  request,
  id,
  panel,
  toast,
  copy,
  close,
  go,
  $,
} from './ui.mjs';
import {
  sports,
  units,
  dayShift,
  reportLine,
  outcome,
  chase,
} from './shared/competition.mjs';
const api = (action, args) => request('race/' + action, args);
const small = (key, label) => b(key, label, 'soft mini');
const btn = (key, label) => b(key, label, 'primary full');
const when = ({ kind }) => (kind === 'result' ? '昨日结果' : '今日进度');
const competitionText = (spec) =>
  ({
    walk: '散步更久的人赢',
    run: '跑得更远的人赢',
    read: '读得更久的人赢',
    steps: '步数更多的人赢',
  })[spec.kind] || (spec.direction === 'low' ? '数值小的赢' : '数值大的赢');
const ico = {
  walk: '<circle cx="14" cy="4" r="1.5"/><path d="m7 13 1-4 5-2 3 5 4 1M13 7l-2 7 4 3 1 5m-5-8-1 4-4 4"/>',
  run: '<circle cx="16" cy="4" r="1.6"/><path d="m5 9 4-3 5 2 2 4 5-1m-7-3-5 6 6 2-2 6m-4-8-3 4-5-1"/>',
  steps:
    '<path d="M3 11C2 5 6 0 9 4c2 3 0 6 0 7zm1 3h5c1 5-5 6-5 0m11 2c0-3-2-7 0-9 4-3 7 3 6 9zm0 3h5c0 5-5 4-5 0"/>',
  read: '<path d="M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 0-5-2-10 0Zm10 1v14"/>',
};
const sportIcon = (k) =>
  '<span class="sportMark ' +
  k +
  '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  (ico[k] || '<path d="M12 4v16M4 12h16"/>') +
  '</svg></span>';
const categories = () =>
  '<div class="sports">' +
  Object.entries(sports)
    .map(([k, s]) =>
      b(
        'race-new:' + k,
        sportIcon(k) +
          '<span><strong>' +
          s.title +
          '</strong><small>' +
          s.label +
          ' · ' +
          s.unit +
          '</small></span>' +
          ic('right'),
        'sport',
      ),
    )
    .join('') +
  '</div>';
export function invites({ arena }) {
  return arena.invited
    .map(
      (x) =>
        '<div class="raceInvite">' +
        avatar(x.owner) +
        '<span><strong>' +
        esc(x.owner.name) +
        '</strong> 邀你参加「' +
        esc(x.spec.title) +
        '」</span>' +
        small('race-review:' + x.id, '查看') +
        '</div>',
    )
    .join('');
}
const summary = (r, me) => esc(headline(r, me));
function tile(r, me) {
  const { spec, today } = r;
  return link(
    'race/' + r.id,
    sportIcon(spec.kind) +
      '<span><strong>' +
      esc(spec.title) +
      '</strong><small>' +
      summary(r, me) +
      '</small></span><span class="headcount">' +
      r.count +
      ' 人</span>' +
      ic('right'),
    'sport raceTile',
  );
}
function banner(content, style = '') {
  return (
    '<section class="raceBanner ' +
    style +
    '"><div>' +
    content +
    '</div></section>'
  );
}
export function arenaPage(state, incoming = '') {
  const { arena: a, me } = state;
  const focus = a.live.find((r) => r.count >= 2) || a.live[0];
  const others = a.live.filter((x) => x !== focus);
  const again = a.archive.find((r) => r.week.canRenew);
  const recent = a.reports.find((x) => !x.seen);
  const main = focus
    ? '<small>' +
      esc(focus.spec.title) +
      ' · ' +
      focus.count +
      ' 人</small><h1>' +
      summary(focus, me) +
      '</h1>' +
      (focus.count > 1
        ? '<p>' +
          focus.today.board
            .filter((x) => x.value !== null)
            .map(
              (p) =>
                esc(p.id === me.id ? '你' : p.name) +
                ' ' +
                esc(units(focus.spec, p.value)),
            )
            .join('　') +
          '</p>'
        : '<p>第二个人加入后，每天自动开赛。</p>') +
      link(
        'race/' + focus.id,
        (focus.count < 2 ? '邀请朋友' : '查看比赛') + ic('right'),
        'primary',
      )
    : '<small>' +
      ic('star') +
      ' 两人就能开赛</small><h1>和朋友比一周</h1><p>每天散步更久的人赢一天。7 天看谁赢得多。</p>' +
      b('race-new:walk', '发起散步赛' + ic('right')) +
      link('demo', '体验三人赛', 'raceSide demoLink');
  return (
    invites(state) +
    incoming +
    (again
      ? link(
          'race/' + again.id,
          ic('star') +
            esc(again.week.headline) +
            ' · ' +
            (again.week.optedIn ? '已选择再比' : '再比一周？') +
            ic('right'),
          'reportStrip',
        )
      : '') +
    (!again && recent
      ? link(
          'reports',
          ic('star') +
            esc(recent.title) +
            ' · ' +
            esc(recent.text.split('\n')[0]) +
            ic('right'),
          'reportStrip',
        )
      : '') +
    banner(main, focus ? 'activeRace' : '') +
    (focus?.week?.start
      ? link(
          'race/' + focus.id,
          esc(modeLabel(focus.week.mode)) +
            '　' +
            esc(focus.week.brief) +
            ic('right'),
          'reportStrip',
        )
      : '') +
    (others.length
      ? '<div class="moreRaces">' +
        others.map((r) => tile(r, me)).join('') +
        '</div>'
      : '') +
    '<div class="raceSection"><h2>发起比赛</h2>' +
    b('race-new:custom', '自定义' + ic('add'), 'minor') +
    '</div>' +
    categories() +
    archiveList(state) +
    '<div class="quickDoor">' +
    link('quick', '玩一局小游戏 ' + ic('right'), 'minor') +
    link('reports', ic('star') + ' Agent 与战报', 'minor') +
    '</div>'
  );
}
export function createPage() {
  return (
    '<div class="raceSection"><h1>一起比什么？</h1></div>' +
    categories() +
    '<div class="newCustom"><h2>自定义比赛</h2>' +
    customFields() +
    btn('race-custom', '选朋友一起玩') +
    '</div>' +
    '<div class="quickDoor">' +
    link(
      'studio',
      ic('star') + ' 让 Agent 创作单局游戏' + ic('right'),
      'minor',
    ) +
    '</div>'
  );
}
function customFields() {
  return '<label>比赛名称<input id="contestTitle" maxlength="24" placeholder="例如，今天谁跳绳最多"></label><div class="fieldPair"><label>单位<input maxlength="8" id="contestUnit" placeholder="次"></label><label>胜负规则<select id="direction"><option value="high">越多越好</option><option value="low">越少越好</option></select></label></div>';
}
function reportRows(reports) {
  return reports
    .map((x) =>
      link(
        'race/' + x.contest,
        '<small>' +
          esc(x.title) +
          ' · ' +
          x.day +
          ' ' +
          (x.kind === 'progress' ? x.atTime : '') +
          ' · ' +
          (x.kind === 'result'
            ? '赛果'
            : x.kind === 'change'
              ? '反超'
              : '进度') +
          (x.version > 1 && x.kind !== 'change' ? ' · 已更正' : '') +
          '</small><strong>' +
          esc(x.text.split('\n')[0]) +
          '</strong><p>' +
          esc(x.text.split('\n')[1]) +
          '</p>' +
          (x.card?.hint ? '<p class="note">' + esc(x.card.hint) + '</p>' : '') +
          (x.note
            ? '<p class="note">' + esc(x.agent) + ' · ' + esc(x.note) + '</p>'
            : ''),
        'reportItem',
      ),
    )
    .join('');
}
const zoneName = (zone) => (zone === 'Asia/Shanghai' ? '北京时间' : esc(zone));
export function reportsPage({ arena: a, me, agent }) {
  const list = a.live.map((r) => tile(r, me)).join('');
  return (
    '<div class="raceSection"><h1>我的战报</h1>' +
    b(
      'agent',
      ic('star') + (agent ? esc(agent.name) : '连接 Agent'),
      'soft mini',
    ) +
    '</div>' +
    '<p class="caption">小拍按 ' +
    zoneName(a.clock.zone) +
    ' 发站内战报。打开比赛可调整时间。</p>' +
    (agent
      ? '<div class="scope">' +
        (a.social
          ? '已允许查看好友、邀请、作品和单局状态。逐人代邀权限在大厅的个人 Agent 管理，撤销概况会清除代邀和待确认邀请。'
          : '允许 ' +
            esc(agent.name) +
            ' 查看好友、邀请、作品与单局状态，并创建比赛。成绩另按每场授权。') +
        small('race-social', a.social ? '撤销' : '允许') +
        '</div>'
      : '') +
    (a.reports.length
      ? reportRows(a.reports)
      : '<div class="reportItem"><strong>还没有战报</strong><p>开赛后默认 20:00 报今日进度，次日 08:00 报输赢。</p></div>') +
    (list
      ? '<h2 class="minorHead">跟踪中的比赛</h2>' + list
      : link('create', '发起比赛', 'primary'))
  );
}
function board(rows, spec, me, total = false) {
  return (
    '<ol class="board">' +
    rows
      .map(
        (p) =>
          '<li class="' +
          (p.id === me.id ? 'self' : '') +
          '"><b>' +
          (p.place ?? '–') +
          '</b>' +
          avatar(p) +
          '<span>' +
          esc(p.id === me.id ? '你' : p.name) +
          '<small>' +
          (total
            ? p.losses + ' 负 · ' + p.draws + ' 平'
            : esc(p.source === '本人' ? '' : p.source || '')) +
          '</small></span><strong class="' +
          (p.place === 1 ? 'gold' : '') +
          '">' +
          (total ? p.value + ' 胜' : esc(units(spec, p.value))) +
          '</strong></li>',
      )
      .join('') +
    '</ol>'
  );
}
function raceHeader(from) {
  const back =
    from === 'archive'
      ? link('archive', '‹ 往期排名', 'minor')
      : from === 'reports'
        ? link('reports', '‹ 我的战报', 'minor')
        : link('', '‹ 全部比赛', 'minor');
  return (
    '<div class="raceSection">' +
    back +
    '<div class="row">' +
    (from === 'reports' ? '' : link('reports', '战报', 'minor')) +
    b('race-options', ic('menu'), 'iconBtn', '比赛设置') +
    '</div></div>'
  );
}
export function racePage(state, r, from) {
  const { me, arena } = state;
  const { spec, today, history, standings, plans } = r;
  const owner = r.owner.id === me.id,
    live = r.count > 1,
    own = today.board.find((p) => p.id === me.id);
  if (r.week) return weeklyPage(state, r, from);
  const target = !r.closed && chase(spec, today, me.id);
  const settings = plans
    .filter((p) => p.enabled)
    .map((p) => p.atTime + ' ' + when(p))
    .join(' · ');
  const past = history
    .map(
      (x) =>
        '<details class="past"><summary>' +
        x.day +
        '　' +
        esc(reportLine(spec, x, me.id)) +
        '</summary>' +
        board(x.board, spec, me) +
        (!r.closed ? small('race-log:' + x.day, '修改我的记录') : '') +
        '</details>',
    )
    .join('');
  return (
    raceHeader(from) +
    banner(
      '<small>' +
        esc(spec.title) +
        ' · ' +
        r.count +
        ' 人</small><h1>' +
        (r.closed ? '比赛已结束' : summary(r, me)) +
        '</h1><p>' +
        esc(
          live
            ? target ||
                competitionText(spec) +
                  ' · ' +
                  (state.cloud ? '北京时间' : '') +
                  '每晚零点结算'
            : r.pending.length
              ? '已邀请 ' + r.pending.map((p) => p.name).join('、')
              : '分享邀请，等一位朋友加入',
        ) +
        '</p>' +
        (r.closed
          ? ''
          : live
            ? b(
                'race-log:' + today.day,
                own?.value == null ? '记录今天' : '更新成绩',
              ) + (owner ? b('race-invite', '邀请朋友', 'raceSide') : '')
            : owner
              ? b('race-invite', '邀请朋友' + ic('right'))
              : ''),
      'inside',
    ) +
    (history[0]?.day === dayShift(today.day, -1)
      ? '<div class="yesterday">昨天 · ' +
        esc(reportLine(spec, history[0], me.id)) +
        '</div>'
      : '') +
    (live
      ? '<div class="scoreGrid"><section><h2>今日排名</h2>' +
        board(today.board, spec, me) +
        '</section><section><h2>累计胜场</h2>' +
        board(standings, spec, me, true) +
        '</section></div>'
      : '') +
    (!r.closed
      ? '<button class="reportStrip" data-a="race-plan">' +
        ic('star') +
        '<span><strong>小拍 · ' +
        (settings ? '定时战报' : '已暂停') +
        '</strong><small>' +
        esc(r.tracking ? syncStatus(r) : settings || '调整汇报时间') +
        '</small></span>' +
        ic('right') +
        '</button>'
      : '') +
    (history.length
      ? '<div class="raceSection"><h2>往日赛果</h2></div>' + past
      : '') +
    (!r.closed && r.since < arena.clock.day && live
      ? b('race-date', '补记其他日期', 'minor')
      : '') +
    (live
      ? '<p class="caption">缺记录时等补记。并列第一记平局。总榜统计本场至今的胜场。' +
        zoneName(arena.clock.zone) +
        '</p>'
      : '')
  );
}

function weeklyPage(state, r, from) {
  const { me } = state,
    { week: w, today, spec, standings, history } = r;
  const owner = r.owner.id === me.id,
    editable = ['playing', 'closing'].includes(w.state),
    live = w.state === 'playing',
    waiting = w.state === 'waiting';
  const self = today.board.find((p) => p.id === me.id);
  const text = waiting
    ? r.pending.length
      ? '已邀请 ' + r.pending.map((p) => p.name).join('、')
      : r.suggested.length
        ? '确认邀请后，等朋友接局。'
        : '朋友加入当天起算 7 天。'
    : w.state === 'stopped'
      ? '已停止跟踪。'
      : context(r, me);
  const settings = r.plans
    .filter((p) => p.enabled)
    .map((p) => p.atTime + ' ' + when(p))
    .join(' · ');
  const actions =
    waiting && owner
      ? b(
          'race-invite',
          r.suggested.length ? '确认邀请' : '邀请朋友' + ic('right'),
        )
      : editable && (!r.tracking || r.readOnly || !live)
        ? b(
            'race-log:' + today.day,
            live
              ? self?.value == null
                ? '记录今天'
                : '更新成绩'
              : '补记最后一天',
          )
        : '';
  const over = w.state === 'final';
  const past = history
    .map(
      (d) =>
        '<details class="past"><summary>' +
        d.day +
        '　' +
        esc(daySummary(spec, d, me, w)) +
        '</summary>' +
        board(d.board, spec, me) +
        (editable ? small('race-log:' + d.day, '修改我的记录') : '') +
        '</details>',
    )
    .join('');
  return (
    raceHeader(from) +
    banner(
      '<small>' +
        esc(spec.title) +
        ' · ' +
        (w.start
          ? over
            ? '周赛结果'
            : w.state === 'closing'
              ? '等待结算'
              : w.state === 'stopped'
                ? '已结束'
                : '第 ' + (w.dates.indexOf(today.day) + 1) + ' / 7 天'
          : esc(modeLabel(spec.mode))) +
        '</small><h1>' +
        summary(r, me)
          .replace(/^(再[走跑读] )(\d[\d.,]* (分钟|公里|步))/, '$1<em>$2</em>')
          .replace('，就能', '<br>就能')
          .replace('，落后', '<br>落后') +
        '</h1><p>' +
        esc(text) +
        '</p>' +
        actions +
        (live && owner && w.canInvite
          ? b('race-invite', '邀请朋友', 'raceSide')
          : ''),
      'inside weekHero ' + (!actions ? 'noAction' : ''),
    ) +
    (waiting
      ? '<p class="caption">' + rule(spec) + ' 首日可再邀人。</p>'
      : '') +
    weekBar(r, me) +
    (over ? renewal(r, state) : '') +
    (w.start
      ? '<section class="weekBoard"><div class="scoreGrid"><section><h2>' +
        (over
          ? '周赛成绩'
          : live
            ? w.mode === 'together'
              ? '今天的进度'
              : '今日排名'
            : '最后一天') +
        '</h2>' +
        (over && w.mode === 'wins'
          ? board(standings, spec, me, true)
          : over && w.mode === 'total'
            ? board(standings, spec, me)
            : board(today.board, spec, me)) +
        '</section></div></section>'
      : '') +
    (live && r.count > 2 && w.mode !== 'together'
      ? '<details class="previousWeeks"><summary>周赛排名</summary>' +
        board(standings, spec, me, w.mode === 'wins') +
        '</details>'
      : '') +
    messages(r, me) +
    (!r.closed && !over
      ? '<button class="reportStrip" data-a="race-plan">' +
        ic('star') +
        '<span><strong>' +
        esc(r.tracking ? state.agent?.name || 'Agent' : '小拍') +
        ' · ' +
        (settings ? '定时战报' : '已暂停') +
        '</strong><small>' +
        esc(r.tracking ? syncStatus(r) : settings || '调整汇报时间') +
        '</small></span>' +
        ic('right') +
        '</button>'
      : '') +
    '<div class="weekTools">' +
    (editable ? b('race-note', '留句话', 'soft mini') : '') +
    (live && r.tracking && !r.readOnly
      ? b('race-log:' + today.day, '改成绩', 'minor')
      : '') +
    (w.start ? b('race-copygame', '另约朋友', 'minor') : '') +
    (w.previous ? link('race/' + w.previous, '上一周', 'minor') : '') +
    '</div>' +
    (history.length && r.count > 2
      ? '<div class="raceSection"><h2>每日成绩</h2></div>' + past
      : '')
  );
}
function daySummary(spec, d, me, w) {
  if (d.status === 'pending' && w.state === 'final') return '缺报，不计分';
  if (d.status === 'pending') return '待补记';
  if (spec.mode === 'together')
    return d.board.every((p) => p.value > 0) ? '一起完成' : '未完成';
  return reportLine(spec, d, me.id);
}
const tracking = () => document.querySelector('#withAgent:checked')?.value;
const pairing = () =>
  document.querySelector('.inlineConnect[open] #inlineCode')?.value.trim() ||
  undefined;
const privacy =
  '参赛者及其获授权的 Agent 能看到昵称和每日成绩。可随时退出或停报。';
function identity(state) {
  return state?.cloud
    ? '<label class="raceIdentity">' +
        avatar(state.me) +
        '<span>我的昵称</span><input id="raceNickname" value="' +
        esc(state.me.name) +
        '" aria-label="我的昵称" autocomplete="nickname" maxlength="12"></label>'
    : '';
}
const editedName = (state) => {
  const name = $('#raceNickname')?.value.trim();
  return name && name !== state.me.name ? name : undefined;
};
export function landing(r, state) {
  if (r.spec.mode)
    return (
      banner(
        '<small>' +
          esc(r.owner.name) +
          ' 邀你一起比</small><h1>' +
          esc(r.spec.title) +
          '</h1><p>' +
          rule(r.spec) +
          '</p>',
        'inside weekHero noAction',
      ) +
      '<section class="weekInvite">' +
      identity(state) +
      '<p>' +
      privacy +
      ' 首日可再加入朋友。</p>' +
      delegation(state, !!state.agent) +
      btn('race-join:' + r.id, '同意并加入周赛') +
      '</section>'
    );
  return (
    banner(
      '<small>' +
        esc(r.owner.name) +
        ' 邀你加入</small><h1>' +
        esc(r.spec.title) +
        '</h1><p>' +
        r.count +
        ' 人已加入 · 每天比' +
        esc(r.spec.label) +
        ' · ' +
        competitionText(r.spec) +
        '</p>' +
        b('race-join:' + r.id, '加入比赛'),
      'inside',
    ) +
    identity(state) +
    '<p class="caption">' +
    privacy +
    '</p>'
  );
}
export const directGames = (to) =>
  '<div class="directSports">' +
  Object.entries(sports)
    .map(([k, s]) => small('race-versus:' + k + '/' + to, s.title))
    .join('') +
  '</div>';
let draft, noteStamp;
function modeSelect(spec) {
  return (
    '<label class="modeLine">比 7 天<select id="weekMode" aria-label="计分方式">' +
    [
      ['wins', '每天比胜负'],
      ['total', '累计总量'],
      ...(spec.kind === 'walk' ? [['together', '一起散步']] : []),
    ]
      .map(
        ([k, label]) =>
          '<option value="' +
          k +
          '" ' +
          (spec.mode === k ? 'selected' : '') +
          '>' +
          label +
          '</option>',
      )
      .join('') +
    '</select></label>'
  );
}
function chooseFriends(state, r) {
  const ids = r ? [...r.today.board, ...r.pending].map((x) => x.id) : [];
  const names = state.edges.filter(
    (x) => x.status === 'friend' && !ids.includes(x.id),
  );
  const title = r ? r.spec.title : draft.title || sports[draft.kind].title;
  panel(
    title,
    (!r ? modeSelect(draft) : '') +
      '<p>' +
      (state.cloud ? '有链接即可加入。' : '') +
      privacy +
      '</p>' +
      (!r ? identity(state) : '') +
      (!r || (state.agent && r.suggested.length && !r.tracking)
        ? delegation(state, !!state.agent)
        : '') +
      names
        .map(
          (p) =>
            '<label class="selectFriend">' +
            avatar(p) +
            esc(p.name) +
            '<input name="friends" type="checkbox" value="' +
            p.id +
            '" ' +
            (r?.suggested.includes(p.id) || (draft?.friend === p.id && !r)
              ? 'checked'
              : '') +
            '></label>',
        )
        .join('') +
      (names.length ? btn('race-send', '邀请选中的朋友') : '') +
      b(
        'race-share',
        ic('share') +
          (state.cloud
            ? r?.access
              ? '再次分享邀请'
              : '分享邀请链接'
            : '生成多人邀请链接'),
        names.length ? 'soft full' : 'primary full',
      ) +
      (r?.access ? b('race-off', '停用邀请链接', 'minor') : '') +
      (!names.length ? link('friends', '管理朋友', 'minor') : ''),
  );
}
function syncStatus(r) {
  const scope = r.readOnly ? '只读 · ' : '';
  const checked = r.automation?.checked;
  if (!checked) return scope + '已授权，等待首次检查';
  const time = (t) =>
    new Date(t).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  return (
    scope +
    '上次检查 ' +
    time(checked) +
    (r.automation.synced
      ? ' · 上次报分 ' + time(r.automation.synced)
      : ' · 还没报分') +
    (r.automation.pending ? ' · 待回执 ' + r.automation.pending + ' 份' : '') +
    (r.automation.lastAck ? ' · 最近回执 ' + time(r.automation.lastAck) : '')
  );
}
function planPanel(state, r) {
  panel(
    '定时战报',
    '<p>每天按 ' +
      zoneName(state.arena.clock.zone) +
      ' 发到你的站内战报。关掉网页也能按时生成。</p>' +
      r.plans
        .map(
          (p) =>
            '<div class="plan"><input type="checkbox" aria-label="开启' +
            when(p) +
            '" id="' +
            p.kind +
            'On" ' +
            (p.enabled ? 'checked' : '') +
            '>' +
            when(p) +
            '<input id="' +
            p.kind +
            'At" aria-label="' +
            when(p) +
            '时间" type="time" value="' +
            p.atTime +
            '"></div>',
        )
        .join('') +
      btn('race-save', '保存时间') +
      (state.agent
        ? (r.tracking
            ? '<strong>' +
              esc(state.agent.name) +
              ' · ' +
              syncStatus(r) +
              '</strong><p>站内出报后，Agent 需要单独安排私聊推送。回执不代表已读。</p>' +
              b('race-task', '复制任务给 Agent', 'soft full')
            : '<p>授权 ' +
              esc(state.agent.name) +
              ' 查看本场排行和战报、调整你的汇报时间，并代记你本人的日总数。请只连接可信的 Agent。</p>') +
          b(
            'race-track',
            r.tracking ? '停止 Agent 跟踪' : '授权 Agent 跟踪',
            'soft full',
          )
        : b('agent', '接入个人 Agent', 'minor')),
  );
}
function inputPanel(r, state, date) {
  const day = date || dayShift(state.arena.clock.day, -1);
  const mine = [r.today, ...r.history]
    .find((x) => x.day === day)
    ?.board.find((p) => p.id === state.me.id);
  const { spec } = r;
  panel(
    spec.title,
    (!date
      ? '<input type="date" id="older" min="' +
        r.since +
        '" max="' +
        state.arena.clock.day +
        '" value="' +
        day +
        '">'
      : '<p>' + day + ' · ' + esc(spec.label) + '</p>') +
      '<label class="raceNumber"><input id="daily" type="number" min="0" step="' +
      1 / spec.scale +
      '" inputmode="' +
      (spec.scale === 1 ? 'numeric' : 'decimal') +
      '" value="' +
      (mine?.value ?? '') +
      '" placeholder="0" aria-label="当天总数">' +
      esc(spec.unit) +
      '</label><p>填写当天总数，更新会替换上次成绩。</p>' +
      btn('race-submit:' + day, '保存并看排名'),
  );
  $('#daily').focus();
  $('#daily').select();
  if ($('#older'))
    $('#older').onchange = (e) => {
      if (e.target.value) inputPanel(r, state, e.target.value);
    };
}
export async function raceAction(
  action,
  x,
  { state, r, refresh, share, cloudInvite, arg, route },
) {
  const uid = state.me.id;
  const code = r?.id;
  const making = !!$('#weekMode');
  async function update(op, extra = {}, dest = '') {
    await api(op, { id: code, ...extra });
    close();
    if (dest) go(dest);
    else await refresh();
  }
  switch (action) {
    case 'note':
      noteStamp = id();
      return panel(
        '给参赛朋友留句话',
        '<p>全体参赛者可见，只发送你写下的原话。</p><input id="weekNote" maxlength="120" placeholder="想说点什么？">' +
          btn('race-say', '发送'),
      );
    case 'thread':
      return panel(
        '本场留言',
        r.messages
          .map(
            (m) =>
              '<p><b>' + esc(m.from.name) + '</b>　' + esc(m.body) + '</p>',
          )
          .join(''),
      );
    case 'say':
      return update('say', {
        stamp: noteStamp,
        body: $('#weekNote').value.trim(),
      });
    case 'day': {
      const d = [r.today, ...r.history].find((d) => d.day === x);
      if (!d) return;
      return panel(
        x,
        board(d.board, r.spec, state.me) +
          (['playing', 'closing'].includes(r.week.state)
            ? btn('race-log:' + x, '修改我的记录')
            : ''),
      );
    }
    case 'renew':
    case 'undo': {
      const next = await api('renew', {
        id: code,
        on: action === 'renew',
        tracking: r.tracking ? state.agent?.id : null,
      });
      if (next.id !== code) return go('race/' + next.id);
      return refresh();
    }
    case 'copygame':
      draft = {
        kind: r.spec.kind,
        title: r.spec.title,
        direction: r.spec.direction,
        unit: r.spec.unit,
        mode: r.spec.mode,
        stamp: id(),
      };
      return chooseFriends(state);
    case 'versus': {
      const [kind, friend] = x.split('/');
      draft = { kind, friend, stamp: id() };
      return chooseFriends(state);
    }
    case 'new':
      if (x === 'custom')
        return panel(
          '创建比赛',
          customFields() + btn('race-custom', '选朋友一起玩'),
        );
      draft = { kind: x, stamp: id() };
      return chooseFriends(state);
    case 'custom': {
      const title = $('#contestTitle').value.trim(),
        unit = $('#contestUnit').value.trim();
      if (!title || !unit) throw Error('请填比赛名称和单位');
      draft = {
        kind: 'custom',
        title,
        unit,
        direction: $('#direction').value,
        stamp: id(),
      };
      return chooseFriends(state);
    }
    case 'invite':
      return chooseFriends(state, r);
    case 'send':
    case 'share': {
      const friends = [
        ...document.querySelectorAll('input[name=friends]:checked'),
      ].map((el) => el.value);
      if (action === 'send' && !friends.length)
        throw Error('请勾选要邀请的朋友');
      const existing = making ? null : code;
      if (making) {
        draft.mode = $('#weekMode').value;
        draft.tracking = tracking();
        draft.connectCode = pairing();
        if (state.cloud) draft.nickname = editedName(state);
      }
      if (state.cloud && action === 'share') {
        $('#status').textContent = '正在准备邀请…';
        return cloudInvite(existing ? { id: existing } : { create: draft });
      }
      const room =
        existing ||
        (
          await api('create', {
            ...draft,
            friends: action === 'send' ? friends : [],
          })
        ).id;
      if (existing && action === 'send')
        await api('invite', { id: room, friends, tracking: tracking() });
      if (action === 'send') {
        close();
        if (!existing) go('race/' + room);
        else await refresh();
        toast('邀请已送达朋友页');
        return;
      }
      const { access } = await api('link', { id: room });
      close();
      if (!existing) {
        history.pushState(null, '', '#/race/' + room);
        await refresh();
      } else r.access = access;
      return share('entry/' + access);
    }
    case 'off':
      return update('link', { off: true });
    case 'review': {
      const item = state.arena.invited.find((i) => i.id === x);
      return panel(
        item.spec.title,
        '<p>' +
          esc(item.owner.name) +
          ' 邀你一起比。' +
          (item.spec.mode ? rule(item.spec) : competitionText(item.spec)) +
          '</p><p>' +
          privacy +
          '</p>' +
          (item.spec.mode ? delegation(state, !!state.agent) : '') +
          btn(
            'race-join:' + x,
            item.spec.mode ? '同意并加入周赛' : '加入比赛',
          ) +
          b('race-decline:' + x, '婉拒', 'minor'),
      );
    }
    case 'join':
      return update(
        'join',
        {
          id: x,
          nickname: editedName(state),
          tracking: tracking(),
          connectCode: pairing(),
          access: route === 'entry' ? arg : null,
        },
        'race/' + x,
      );
    case 'decline':
      return update('decline', { id: x });
    case 'log':
      return inputPanel(r, state, x);
    case 'date':
      return inputPanel(r, state);
    case 'submit': {
      const field = $('#daily');
      if (field.value === '' || !field.reportValidity())
        throw Error('请填写有效的日总数');
      const row = [r.today, ...r.history]
        .find((t) => t.day === x)
        ?.board.find((p) => p.id === uid);
      return update('record', {
        day: x,
        todayOnly: x === state.arena.clock.day,
        value: field.valueAsNumber,
        revision: row?.revision || 0,
      });
    }
    case 'plan':
      return planPanel(state, r);
    case 'save': {
      const plans = r.plans.map((p) => ({
        kind: p.kind,
        enabled: $('#' + p.kind + 'On').checked,
        atTime: $('#' + p.kind + 'At').value,
      }));
      const inputs = document.querySelectorAll('.plan input');
      for (const input of inputs) input.disabled = true;
      try {
        await update('plans', { plans });
        return toast('战报时间已保存');
      } finally {
        for (const input of inputs) input.disabled = false;
      }
    }
    case 'task':
      return copy(
        '请先核对玩家 ' +
          state.me.id +
          '，用一拍的 yipai_sync（ids 仅传这一场）建立或复用定期跟踪任务。比赛 ID（' +
          code +
          '）。' +
          (r.readOnly
            ? '仅查看战报与回执，不采集或写入成绩。'
            : '根据已有授权数据同步本人日总数，缺数据时跳过。') +
          '按计划把进度、赛果和更正私发给我，确认送达才用 yipai_ack。只发送 deliveries，按站点、玩家和 key 去重。支持卡片时使用 card，缺数不判负，更正注明新版。确认下次执行时间和取消方式。没有工具就说明。技能说明如下。\n' +
          (state.cloud
            ? location.origin + '/SKILL.md'
            : 'https://github.com/cubxxw/yipai/blob/main/skills/yipai/SKILL.md'),
      );
    case 'track': {
      const on = !r.tracking;
      await api('track', { id: code, on });
      if (on) {
        r.tracking = true;
        r.automation = null;
        planPanel(state, r);
      } else {
        close();
        await refresh();
      }
      return;
    }
    case 'social':
      return update('social', { on: !state.arena.social });
    case 'options':
      return panel(
        r.spec.title,
        '<p>' +
          (r.week
            ? rule(r.spec) + ' 首日可加入。第 8 天 08:00 结算，缺报日不计分。 '
            : '') +
          esc(privacy) +
          '</p>' +
          (r.closed && r.tracking
            ? b('race-track', '停止 Agent 查看本场', 'soft full')
            : '') +
          (r.closed
            ? link('', '回首页', 'soft full')
            : b('race-plan', '定时战报与 Agent', 'soft full') +
              b(
                'race-confirm',
                uid === r.owner.id ? '结束整场比赛' : '退出比赛',
                'minor',
              )),
      );
    case 'confirm':
      return panel(
        '确认' + (uid === r.owner.id ? '结束比赛' : '退出比赛') + '？',
        '<p>' +
          (uid === r.owner.id
            ? '所有人将停止比赛和战报。'
            : '停止战报并撤回你今天的成绩，往日赛果保留。') +
          '</p>' +
          btn('race-stop', '确认'),
      );
    case 'stop':
      await api(uid === r.owner.id ? 'end' : 'leave', { id: code });
      close();
      return go('');
  }
}

// Ephemeral, visibly labelled tutorial. No participants, records or invitations are created.
export function demoPage(layout) {
  const uid = 'demo',
    me = { id: uid, name: '你', avatar: 0 };
  const spec = { ...sports.walk, direction: 'high' };
  const standings = (minutes) => [
    { ...me, value: minutes },
    { name: '阿夏', id: 'a', avatar: 1, value: 39 },
    { name: '山雀', id: 's', avatar: 2, value: 42 },
  ];
  function paint(minutes, final = false) {
    const result = outcome(
      spec,
      '2026-11-08',
      final ? '2026-11-09' : '2026-11-08',
      standings(minutes),
    );
    const title = reportLine(spec, result, uid);
    const action = final
      ? '再体验一次'
      : minutes < 42
        ? '再走 15 分钟'
        : '查看明早战报';
    layout(
      '<div class="raceSection">' +
        link('', '‹ 比赛首页', 'minor') +
        '<span>三人赛示例 · 不保存</span></div>' +
        banner(
          '<small>' +
            ic('star') +
            (final ? '小拍 · 次日 08:00 战报' : '每日散步 · 3 人') +
            '</small><h1>' +
            esc(title) +
            '</h1><p>' +
            (final
              ? '昨天走了 ' + minutes + ' 分钟，拿下第一个胜场。'
              : minutes < 42
                ? '你走了 28 分钟，山雀走了 42 分钟。'
                : '你从第三追到了第一。还没到零点。') +
            '</p><button id="demoNext" class="primary">' +
            action +
            ic('right') +
            '</button>',
          'inside',
        ) +
        '<h2 class="minorHead">' +
        (final ? '昨日排名' : '今日排名') +
        '</h2>' +
        board(result.board, spec, me) +
        '<div class="quickDoor">' +
        b('race-new:walk', '邀请朋友开一场', 'primary') +
        '</div>',
      'arena raceView',
    );
    $('#demoNext').onclick = () =>
      paint(final ? 28 : 43, !final && minutes > 42);
  }
  paint(28);
}
