import { requireOK as ok } from '../public/shared/rules.mjs';

// A room's updated time also changes on joins and new rounds. Keep the actual
// reveal time separately. Older rounds have no date, and retain their order.
export function playRecords({ db, all, run, now, board }) {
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
  function page(uid, { filter = '', offset = 0 }) {
    const stats = summary(uid);
    ok(
      filter === '' || stats.counts.some((x) => x.kind === filter),
      '请重新选择玩法',
    );
    ok(Number.isSafeInteger(offset) && offset >= 0, '页码无效');
    const size = 12;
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
      return {
        id: r.id,
        seq: r.seq,
        finished: r.finished,
        kind: v.g.kind,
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
    return {
      ...stats,
      filter,
      offset,
      size,
      entries,
      more: rows.length > size,
    };
  }
  return { finish, summary, page };
}
