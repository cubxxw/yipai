// Both the trusted service and the offline example use the same calendar and scorer.
// Days are integer Shanghai calendar dates, independent of server/phone locale.
const DAY = 86400000;
const day = (ms) => Math.floor((ms + 8 * 3600000) / DAY);
const monday = (d) => d - ((d + 3) % 7);
const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const dates = (start) => days.map((_, i) => start + i);
const md = (d) => {
  const date = new Date(d * DAY);
  return (
    date.getUTCMonth() + 1 + '.' + String(date.getUTCDate()).padStart(2, '0')
  );
};
const span = (start) => md(start) + ' – ' + md(start + 6);
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const number = (n) => Number.isSafeInteger(n) && n >= 0;
function personal(values) {
  const valid = values.filter(number);
  const sum = valid.reduce((v, n) => v + n, 0);
  const best = valid.length ? Math.max(...valid) : null;
  const peak = values.indexOf(best);
  return {
    sum: fmt(sum),
    average: valid.length ? fmt(Math.round(sum / valid.length)) : '—',
    count: valid.length,
    best: valid.length ? fmt(best) : '',
    peak: valid.length ? days[peak] : '',
    bars: days.map((name, i) => ({
      name,
      steps: number(values[i]) ? fmt(values[i]) : '—',
      peak: valid.length > 0 && values[i] === best,
      height: !number(values[i])
        ? 0
        : Math.max(2, Math.round((46 * values[i]) / (best || 1))),
    })),
  };
}
// Only expose the closest contested day and aggregate difference. A row of seven
// exact deltas would reconstruct the other person's full activity record.
function compare(start, today, you, other) {
  let a = 0,
    b = 0,
    valid = 0,
    diff = 0,
    closest = null;
  const line = days.map((name, i) => {
    if (start + i === today) return { name, who: 'today' };
    if (start + i > today) return { name, who: 'later' };
    if (!number(you[i]) || !number(other[i]))
      return { name, who: !number(you[i]) ? 'meMissing' : 'peerMissing' };
    const n = you[i] - other[i];
    valid++;
    diff += n;
    if (n > 0) a++;
    if (n < 0) b++;
    if (n !== 0 && (!closest || Math.abs(n) < Math.abs(closest.n)))
      closest = { i, n };
    return { name, who: n > 0 ? 'me' : n < 0 ? 'peer' : 'tie' };
  });
  if (closest && valid === 7) line[closest.i].margin = Math.abs(closest.n);
  return { a, b, valid, diff: valid === 7 ? diff : null, line };
}
module.exports = { day, monday, days, dates, span, fmt, compare, personal };
