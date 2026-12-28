// Daily values are stored as integer steps, minutes, or hundredths of a km.
export const sports = {
  walk: { title: '每日散步', unit: '分钟', label: '散步时长', max: 1440 },
  run: { title: '每日跑步', unit: '公里', label: '跑步距离', scale: 100 },
  steps: { title: '每日步数', unit: '步', label: '全天步数' },
  read: { title: '每日阅读', unit: '分钟', label: '阅读时长', max: 1440 },
};
export const dayShift = (day, n) => {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
};
export function localClock(now) {
  const date = new Date(now);
  const pad = (x) => String(x).padStart(2, '0');
  return {
    day: [
      date.getFullYear(),
      pad(date.getMonth() + 1),
      pad(date.getDate()),
    ].join('-'),
    time: [pad(date.getHours()), pad(date.getMinutes())].join(':'),
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
export function units(spec, n) {
  return n == null
    ? '待记录'
    : n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' ' + spec.unit;
}
export function rank(rows, direction = 'high') {
  const sign = direction === 'low' ? 1 : -1;
  rows.sort((a, b) =>
    a.value === null
      ? Number(b.value !== null)
      : b.value === null
        ? -1
        : sign * (a.value - b.value),
  );
  let place = 0;
  return rows.map((r, i) => {
    if (!i || r.value !== rows[i - 1].value) place = i + 1;
    return { ...r, place: r.value === null ? null : place };
  });
}
export function outcome(spec, day, today, rows) {
  const board = rank(rows, spec.direction);
  const missing = board.filter((x) => x.value === null).map((x) => x.id);
  const leaders = board.filter((x) => x.place === 1).map((x) => x.id);
  const status =
    board.length < 2
      ? 'waiting'
      : day >= today
        ? 'live'
        : missing.length
          ? 'pending'
          : leaders.length === 1
            ? 'settled'
            : 'draw';
  const gap =
    board[1]?.value == null
      ? null
      : Number(Math.abs(board[0].value - board[1].value).toFixed(2));
  return { day, status, board, missing, leaders, gap };
}
export function reportLine(spec, result, uid) {
  const { board, leaders, missing, status, gap } = result;
  const name = (r) => (r.id === uid ? '你' : r.name);
  if (status === 'waiting') return '还差一位朋友开赛';
  const absent = board
    .filter((x) => x.value === null)
    .map(name)
    .join('、');
  const leader = board
    .filter((x) => x.place === 1)
    .map(name)
    .join('、');
  if (!leader)
    return status === 'pending' ? '都还没补记，胜负待定' : '还没有人记录成绩';
  const gapText = gap ? '，领先 ' + units(spec, gap) : '';
  if (status === 'draw') return leader + ' 并列第一';
  if (status === 'settled') {
    if (leaders.includes(uid)) return '你赢了' + gapText;
    const me = board.find((p) => p.id === uid);
    return (
      leader +
      '赢了，' +
      (me
        ? '你落后 ' +
          units(spec, Number(Math.abs(me.value - board[0].value).toFixed(2)))
        : gapText.slice(1))
    );
  }
  const state =
    leaders.length > 1 ? leader + ' 并列领先' : leader + '暂列第一' + gapText;
  if (status === 'pending') return '等' + absent + '补记，胜负待定';
  if (missing.length)
    return missing.includes(uid)
      ? '你还没记，' + leader + '暂列第一'
      : state + '，还差 ' + missing.length + ' 人记录';
  const me = board.find((x) => x.id === uid);
  if (me && me.place > 1) {
    const delta = Math.abs(me.value - board[0].value);
    return (
      '你排第 ' + me.place + '，落后 ' + units(spec, Number(delta.toFixed(2)))
    );
  }
  return state;
}

// Smallest increment that changes the lead, expressed in the sport's own units.
export function chase(spec, today, uid) {
  const verb = { walk: '走', run: '跑', steps: '走', read: '读' }[spec.kind];
  const own = today.board.find((p) => p.id === uid);
  if (!verb || own?.place == null || own.place === 1 || today.missing.length)
    return '';
  const scale = spec.scale || 1;
  const top = today.board[0];
  if (spec.max && top.value >= spec.max) return '';
  const delta = (Math.round((top.value - own.value) * scale) + 1) / scale;
  return (
    '再' +
    verb +
    ' ' +
    units(spec, delta) +
    '，就能反超' +
    (today.leaders.length > 1 ? '并列榜首' : top.name)
  );
}
