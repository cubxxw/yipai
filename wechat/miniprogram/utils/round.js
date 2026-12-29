// Count only visible, sealed head-to-head rounds of the built-in game.
// Exclude custom rules, three-player ties, spectators and different opponents.
function record(room, mine, peer) {
  if (room.g.id !== 'number' || !mine || !peer) return '';
  let wins = 0,
    draws = 0,
    losses = 0;
  function count(rows) {
    if (rows.length !== 2) return;
    const a = rows.find((p) => p.id === mine.id);
    const b = rows.find((p) => p.id === peer.id);
    if (!a?.place || !b?.place) return;
    if (a.place === b.place) draws++;
    else if (a.place < b.place) wins++;
    else losses++;
  }
  for (const previous of room.past || []) {
    if (previous.game === room.g.id) count(previous.rows);
  }
  count(room.rows);
  return wins + draws + losses > 1
    ? wins + ' 胜 ' + draws + ' 平 ' + losses + ' 负'
    : '';
}

// Membership can change after a reveal. Use the actual players for the result
// and the current members for live progress. Never derive points from a pick.
function roundView(room, me) {
  if (!room?.seq || !room.played) return null;
  const { team, played, sealed, done, rows, host } = room;
  const number = room.g.kind === 'number';
  const waiting = number && done && !sealed;
  const solo = waiting && team.length === 1;
  const missed = sealed && !done;
  const duel = number && sealed && done && rows.length === 2;
  const mine = rows.find((x) => x.id === me.id);
  const peer = rows.find((x) => x.id !== me.id);
  const others = team.filter((p) => !played.includes(p.id));
  const pending =
    others.length === 1 ? others[0].name : '另外 ' + others.length + ' 人';
  const caption = sealed
    ? missed
      ? '本局已结束'
      : played.length + ' 人已揭晓'
    : solo
      ? '已选好'
      : played.length + ' / ' + team.length + ' 已玩';
  const heading = missed
    ? '从下一局开始'
    : waiting
      ? solo
        ? '等朋友加入'
        : '等' + pending + '选牌'
      : room.result || (done ? '等大家揭晓' : room.g.prompt);
  const next =
    sealed && !host && !missed && number ? '房主开下一局后，你会自动进入' : '';
  const explanation =
    number && sealed && done
      ? room.difference ||
        (duel && mine?.detail === peer?.detail && mine?.note === peer?.note
          ? '都' + mine.detail + '，各得 ' + mine.note
          : duel
            ? '两人同分'
            : '看看每个人选了什么')
      : '';
  return {
    number,
    waiting,
    solo,
    missed,
    duel,
    caption,
    heading,
    next,
    explanation,
    record: duel ? record(room, mine, peer) : '',
    // No raw choice is sent for any other player before the reveal.
    choice: waiting && mine ? mine.detail : '',
    scores: duel && mine && peer ? [mine, peer] : rows,
  };
}

function opponentFor(room, me, edges) {
  if (
    !room?.sealed ||
    !room.done ||
    room.played?.length !== 2 ||
    !room.played.includes(me.id)
  )
    return null;
  const peer = room.team.find(
    (x) => x.id !== me.id && room.played.includes(x.id),
  );
  if (!peer) return null;
  const status = edges.find((e) => e.id === peer.id)?.status;
  return { ...peer, status: status || 'new' };
}
module.exports = { roundView, opponentFor };
