import { base, topic, requireOK as ok } from '../public/shared/rules.mjs';

// One opt-in per person. Show a single shared answer only to a mutual match.
// Exclude custom prompts, previous partners and existing connections.
export function introductions({ db, get, run, matches, user, ident }) {
  db.exec(`CREATE TABLE IF NOT EXISTS seeking(uid TEXT PRIMARY KEY,q INTEGER,pick INTEGER,peer TEXT);
 CREATE INDEX IF NOT EXISTS interest ON seeking(q,pick,peer);
 CREATE TABLE IF NOT EXISTS encounters(a TEXT,b TEXT,PRIMARY KEY(a,b));`);
  const entry = (uid) => get('SELECT * FROM seeking WHERE uid=?', uid);
  function status(uid) {
    const row = entry(uid);
    if (!row) return null;
    return {
      label: topic(base('know'), row.q).labels[row.pick],
      peer: row.peer ? ident(user(row.peer)) : null,
    };
  }
  function leave(uid) {
    const row = entry(uid);
    if (row) run('DELETE FROM seeking WHERE uid=? OR peer=?', uid, uid);
  }
  function seek(uid, id) {
    const r = matches.room(id);
    ok(
      r?.owner === uid &&
        r.state === 'solo' &&
        r.gameId === 'know' &&
        get(
          "SELECT 1 FROM cards WHERE room=? AND uid=? AND agent='local'",
          id,
          uid,
        ),
      '请先玩一局小拍的题。',
    );
    const { params, players } = matches.view(r, uid),
      q = params.q,
      pick = players[0].answer.own;
    const previous = entry(uid);
    if (previous) {
      ok(
        previous.q === q && previous.pick === pick,
        '你已在找同好，请先结束上一次。',
        409,
      );
      return status(uid);
    }
    const peer = get(
      `SELECT uid FROM seeking WHERE q=? AND pick=? AND peer IS NULL
  AND NOT EXISTS(SELECT 1 FROM connections WHERE (a=? AND b=uid) OR (b=? AND a=uid))
  AND NOT EXISTS(SELECT 1 FROM encounters WHERE (a=? AND b=uid) OR (b=? AND a=uid))
  ORDER BY rowid LIMIT 1`,
      q,
      pick,
      uid,
      uid,
      uid,
      uid,
    )?.uid;
    run('INSERT INTO seeking VALUES(?,?,?,?)', uid, q, pick, peer || null);
    if (peer) {
      run('UPDATE seeking SET peer=? WHERE uid=?', uid, peer);
      run('INSERT INTO encounters VALUES(?,?)', uid, peer);
    }
    return status(uid);
  }
  return { status, seek, leave };
}
