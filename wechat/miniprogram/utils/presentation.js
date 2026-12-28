const { days, fmt, span, personal } = require('./week');
const words = {
  tie: '平手',
  later: '未到',
  today: '进行中',
  meMissing: '待同步',
  peerMissing: '等对方',
  me: '你赢',
  peer: '对方赢',
};
function formatPair(p, db, index) {
  const live = p.start > db.week,
    latest = p.start === db.week;
  const { a, b, valid, diff } = p;
  const star = p.line.findIndex((x) => x.margin);
  const yesterday = db.today - 1 - p.start;
  const missing = p.line.filter(
    (x) => x.who === 'meMissing' || x.who === 'peerMissing',
  );
  const freshness = !live
    ? ''
    : yesterday < 0
      ? '今晚结束后，明天可看第一分'
      : missing.length
        ? '还有 ' + missing.length + ' 天待同步，暂不计分'
        : '双方记录已齐，计至昨天';
  const i =
    index !== undefined
      ? index
      : live && yesterday >= 0
        ? yesterday
        : star >= 0
          ? star
          : 0;
  const cells = p.line.map((x, k) => ({
    ...x,
    selected: k === i,
    label: words[x.who],
    tip: x.margin ? fmt(x.margin) : '',
  }));
  const result = a > b ? '你赢了' : a < b ? p.peer + ' 赢了' : '打成平手';
  const surprise = (a > b && diff < 0) || (a < b && diff > 0);
  let title = result,
    detail = '';
  if (!valid) title = live ? '还没有结算的日子' : '还没有可比的记录';
  else if (live)
    title =
      a === b
        ? '目前打平'
        : a > b
          ? '你领先 ' + (a - b) + ' 分'
          : p.peer + ' 领先 ' + (b - a) + ' 分';
  else if (valid === 7 && surprise)
    title =
      (diff < 0 ? '少走 ' : '多走 ') +
      fmt(Math.abs(diff)) +
      ' 步，' +
      (a > b ? '你却赢了' : '你却输了');
  else if (a === b) title = '你们打成了平手';
  else if (valid === 7 && Math.abs(a - b) === 1)
    title = a > b ? '只差一分，你赢了' : '只差一分，就能追平';
  else if (a === valid) title = '每个有记录的日子都赢了';
  else if (b === valid) title = p.peer + ' 拿下了每一分';
  const x = cells[i];
  detail = live && i === yesterday ? '昨天，' : days[i] + '，';
  detail +=
    x.who === 'later' || x.who === 'today'
      ? '当天结束后才算分'
      : x.who === 'meMissing'
        ? '等你同步微信运动'
        : x.who === 'peerMissing'
          ? '等' + p.peer + ' 打开一拍同步'
          : x.who === 'tie'
            ? '两人步数相同，都不得分'
            : (x.who === 'me' ? '你' : p.peer) +
              (x.margin
                ? '多走了 ' + fmt(x.margin) + ' 步，拿下这一分'
                : '拿下这一分');
  const status = live
    ? '进行中'
    : !latest
      ? '已结束'
      : p.vote && p.asked
        ? '已续赛'
        : p.vote
          ? '等对方同意'
          : p.asked
            ? '邀你再比'
            : '已结束';
  return {
    id: p.id,
    peer: p.peer,
    period: span(p.start),
    live,
    valid,
    latest,
    title,
    detail,
    cells,
    a,
    b,
    status,
    partial: valid < 7 && !live ? '只比双方都有记录的 ' + valid + ' 天' : '',
    vote: p.vote,
    asked: p.asked,
    hint: live
      ? freshness + ' · 周一看整周结果'
      : !latest
        ? '从最近的周报发起新一局'
        : p.vote && p.asked
          ? '双方已同意，打开时同步昨日步数'
          : p.vote
            ? '等对方同意，随时可在「我的对局」查看'
            : p.asked
              ? p.peer + ' 也想再比，打开时同步昨日步数'
              : '两人同意后，打开时同步，周一看结果',
    cta: live
      ? '同步最新进度'
      : !latest
        ? '回到上周周报'
        : p.vote && p.asked
          ? '看本周进度'
          : p.vote
            ? '查看我的对局'
            : p.asked
              ? '同意这周再比'
              : '这周再比',
  };
}
function pageView(db, mode, id, index, card) {
  const week = card ? card.start : db.week;
  const pairs = db.pairs.map((p) => formatPair(p, db));
  const p = db.pairs.find((x) => x.id === id);
  const pair = mode === 'pair' && p ? formatPair(p, db, index) : null;
  const stats = personal(db.values || []);
  const k = index === undefined ? stats.bars.findIndex((b) => b.peak) : index;
  const selected = stats.bars[k] || null;
  return {
    mode,
    period: span(week),
    alias: db.alias || '',
    peer: card ? card.peer : '',
    hasMine: !!db.values,
    cardWeek: week === db.week ? '上周' : '那周',
    stats,
    selected,
    selectedIndex: k,
    pair,
    pairs,
    canShare: !!db.token && db.slots !== 0,
    hasToken: !!db.token,
    slots: db.slots === undefined ? 4 : db.slots,
    hasHistory: !!db.values || pairs.length > 0,
  };
}
module.exports = { pageView };
