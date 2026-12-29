// A local JSON-lines source for agents that support event-driven workflows.
// Never wakes a model or sends messages on its own.
export function eventFeed() {
  let previous = new Map();
  return function update(arena) {
    const next = new Map(),
      events = [];
    for (const invite of arena.play?.inbox || []) {
      const name = 'invite/' + invite.open;
      const fingerprint = JSON.stringify([invite.game, invite.seq]);
      if (previous.get(name) !== fingerprint)
        events.push({ type: 'invite', ...invite });
      next.set(name, fingerprint);
    }
    for (const c of arena.competitions) {
      const changes = c.today.board.map((p) => [p.id, p.revision]);
      const fingerprint = JSON.stringify([
        c.today.day,
        changes,
        c.week,
        c.standings,
      ]);
      const name = 'standings/' + c.id;
      if (previous.get(name) !== fingerprint)
        events.push({
          type: 'standings',
          id: c.id,
          day: c.today.day,
          changes,
          summary: c.summary,
          board: c.today.board,
          week: c.week,
          standings: c.standings,
        });
      next.set(name, fingerprint);
    }
    for (const item of arena.reports) {
      const name = 'report/' + item.id;
      if (previous.get(name) !== item.version)
        events.push({ type: 'report', ...item });
      next.set(name, item.version);
    }
    previous = next;
    return events;
  };
}
