// Fictional, process-local, never sent to the service or shared as a result.
const { day, monday, compare } = require('./week');
const mine = [7123, 4551, 9125, 3214, 8265, 8530, 7012];
const peer = [6125, 9000, 8870, 10000, 6400, 8507, 7330];
function demo() {
  const week = monday(day(Date.UTC(2026, 11, 23)));
  return {
    week,
    today: week + 10,
    values: mine,
    alias: '小鹿',
    token: '',
    pairs: [
      {
        id: 'sample',
        peer: '阿夏',
        start: week,
        vote: false,
        asked: true,
        ...compare(week, week + 10, mine, peer),
      },
    ],
  };
}
function replay(s) {
  s.pairs.find((p) => p.id === 'sample').vote = true;
  s.pairs.find((p) => p.id === 'sample').next = 'live';
  s.pairs.unshift({
    id: 'live',
    peer: '阿夏',
    start: s.week + 7,
    vote: false,
    asked: false,
    ...compare(s.week + 7, s.today, [6400, 9200, 8123], [7400, 8900, 8100]),
  });
}
module.exports = { demo, replay };
