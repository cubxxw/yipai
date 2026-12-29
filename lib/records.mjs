import { requireOK as ok } from '../public/shared/rules.mjs';

// A room's updated time also changes on joins and new rounds. Keep the actual
// reveal time separately. Older rounds have no date, and retain their order.
export function playRecords({ db, all, run, now, board, scoreRound }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS party_finishes(
      party TEXT, seq INTEGER, finished INTEGER, PRIMARY KEY(party,seq)
    );
    CREATE INDEX IF NOT EXISTS moves_by_player ON party_moves(uid,party,seq);
  `);
  function finish(p) {
    run(
      'INSERT OR REPLACE INTO party_finishes VALUES(?,?,?)',
      p.id,
      p.seq,
      Number(now()),
    );
  }

  // Same access boundary as room history, plus actual participation. An exit,
  // closure or rejoin must immediately narrow both counts and details.
  const visible = `
    FROM party_moves mine
    JOIN party_rounds r ON r.party=mine.party AND r.seq=mine.seq
    JOIN parties p ON p.id=r.party AND p.closed=0
    JOIN party_members m ON m.party=p.id AND m.uid=mine.uid AND m.since<=r.seq
    LEFT JOIN party_finishes f ON f.party=r.party AND f.seq=r.seq
    WHERE mine.uid=? AND r.sealed=1`;
  const kind = "json_extract(r.spec,'$.kind')";
  function summary(uid) {
    const counts = all(
      `SELECT ${kind} kind, count(*) count ${visible}
      GROUP BY kind ORDER BY count DESC,kind`,
      uid,
    );
    const total = counts.reduce((n, x) => n + x.count, 0);
    return { total, counts };
  }
  // Only direct, competitive duels have a win rate. A co-op guess, movie
  // reaction, or multi-player ranking is not a one-on-one loss.
  function tallies(uid) {
    const peers = new Map(),
      variants = new Map();
    const fresh = () => ({ wins: 0, losses: 0, draws: 0 });
    const overall = fresh();
    const duels = all(
      `WITH eligible AS (
        SELECT r.party,r.seq,r.spec,mine.pick ${visible}
          AND ${kind} IN ('clock','number')
          AND (SELECT count(*) FROM party_moves x WHERE x.party=r.party AND x.seq=r.seq)=2
      )
      SELECT e.spec,e.pick,other.uid,other.pick rival
      FROM eligible e JOIN party_moves other USING(party,seq)
      WHERE other.uid<>?`,
      uid,
      uid,
    );
    for (const d of duels) {
      const g = JSON.parse(d.spec);
      const [a, b] = scoreRound(g, [{ pick: d.pick }, { pick: d.rival }]);
      const slot =
        a.value === b.value ? 'draws' : a.value > b.value ? 'wins' : 'losses';
      const peer = peers.get(d.uid) || fresh();
      const key = g.id + '@' + (g.version || 0);
      const variant = variants.get(key) || {
        ...fresh(),
        key,
        title: g.title,
        edition: g.official
          ? '原版'
          : g.version
            ? '改编版 v' + g.version
            : '自定义',
        played: 0,
      };
      variant[slot]++;
      variant.played++;
      variants.set(key, variant);
      peer[slot]++;
      overall[slot]++;
      peers.set(d.uid, peer);
    }
    const played = duels.length;
    return {
      overall: {
        ...overall,
        played,
        percent: played ? Math.round((100 * overall.wins) / played) : null,
      },
      peers,
      details: [...variants.values()]
        .sort((a, b) => b.played - a.played)
        .map((v) => ({ ...v, percent: Math.round((v.wins * 100) / v.played) })),
    };
  }
  function page(uid, { filter = '', offset = 0 }, games = [], friends = []) {
    const stats = summary(uid);
    ok(
      filter === '' || stats.counts.some((x) => x.kind === filter),
      '请重新选择玩法',
    );
    ok(Number.isSafeInteger(offset) && offset >= 0, '页码无效');
    const size = 12;
    // Keep personal insights out of the aggregate shared with an Agent. Count
    // the full visible history once, independently of the current tab/page.
    const [insights] = all(
      `WITH rounds AS (SELECT r.party,r.seq,f.finished ${visible}),
            peers AS (
              SELECT p.name,m.uid partner, count(*) games
              FROM rounds r JOIN party_moves m USING(party,seq)
              JOIN people p ON p.id=m.uid WHERE m.uid<>?
              GROUP BY m.uid ORDER BY games DESC, max(r.finished) DESC, m.uid LIMIT 1
            )
        SELECT count(*) recent, (SELECT name FROM peers) companion,
               (SELECT partner FROM peers) partner,
               (SELECT count(DISTINCT COALESCE(json_extract(rr.spec,'$.id'),json_extract(rr.spec,'$.kind'))) FROM rounds JOIN party_rounds rr USING(party,seq)) variants,
               (SELECT games FROM peers) together
        FROM rounds WHERE finished >= ?`,
      uid,
      uid,
      Number(now()) - 7 * 86400000,
    );
    const rows = all(
      `SELECT p.id,p.owner,p.seq currentSeq,r.seq,r.spec,r.sealed,f.finished
      ${visible} AND (?='' OR ${kind}=?)
      ORDER BY f.finished DESC, f.rowid DESC, r.rowid DESC LIMIT ? OFFSET ?`,
      uid,
      filter,
      filter,
      size + 1,
      offset,
    );
    const entries = rows.slice(0, size).map((r) => {
      const v = board({ id: r.id, owner: r.owner, seq: r.currentSeq }, r, uid);
      // Only offer published rules still at the recorded revision. Private
      // questions and videos are not recreated or shared by replay.
      const published = games.find(
        (g) =>
          g.id === v.g.id &&
          ['clock', 'know', 'number', 'exam', 'reel'].includes(g.kind) &&
          !v.g.agentCard &&
          !g.id.startsWith('agent-'),
      );
      const choice = published?.version === v.g.version ? published : null;
      const edition = !v.g.official && v.g.version ? v.g.version : null;
      const peer =
        v.rows.length === 2 &&
        friends.find(
          (f) =>
            f.status === 'friend' &&
            v.rows.some((row) => row.id === f.id && row.id !== uid),
        );
      return {
        id: r.id,
        seq: r.seq,
        roundNumber: v.g.roundNumber || r.seq,
        finished: r.finished,
        kind: v.g.kind,
        edition,
        update:
          edition && published && !choice
            ? {
                title: published.title,
                version: published.version,
                id: published.id,
              }
            : null,
        rematch: choice?.id || '',
        revision: choice?.version,
        partner: choice && peer ? { id: peer.id, name: peer.name } : null,
        replay:
          r.owner === uid && r.seq === r.currentSeq && choice ? choice.id : '',
        title: v.g.title,
        result: v.result,
        players: v.rows.map(({ id, name, detail, note }) => ({
          name,
          detail,
          note,
          me: id === uid,
        })),
      };
    });
    const { peers, overall, details } = tallies(uid);
    const { partner, ...summaryStats } = insights;
    return {
      ...stats,
      insights: { ...summaryStats, versus: peers.get(partner) },
      duel: overall,
      details,
      pastOnly:
        !stats.total &&
        !!all(
          'SELECT 1 FROM party_moves m JOIN party_rounds r USING(party,seq) WHERE m.uid=? AND r.sealed=1 LIMIT 1',
          uid,
        ).length,
      filter,
      offset,
      size,
      entries,
      more: rows.length > size,
    };
  }
  return { finish, summary, page, tallies };
}
