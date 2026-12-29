import { bulletin, cardFor } from './bulletin.mjs';
import {
  chase,
  dayShift,
  reportLine,
  units,
} from '../public/shared/competition.mjs';
import { line, requireOK as ok } from '../public/shared/rules.mjs';

// Dates and watermarks, not elapsed 24-hour intervals. The caller runs tick in a transaction.
export function createReporter({ db, run, get, all, clock, find, byDate }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS plans(seat INTEGER,kind TEXT,atTime TEXT,enabled INTEGER,due TEXT,PRIMARY KEY(seat,kind));
 CREATE TABLE IF NOT EXISTS dispatches(id INTEGER PRIMARY KEY,seat INTEGER,kind TEXT,day TEXT,text TEXT,atTime TEXT,seen INTEGER DEFAULT 0,version INTEGER DEFAULT 1,UNIQUE(seat,kind,day));
 CREATE TABLE IF NOT EXISTS dispatch_cards(dispatch INTEGER PRIMARY KEY, version INTEGER, card TEXT);
 CREATE TABLE IF NOT EXISTS report_notes(dispatch INTEGER PRIMARY KEY,version INTEGER,agent TEXT,note TEXT);
 CREATE INDEX IF NOT EXISTS next_reports ON plans(enabled,due,atTime);
 `);
  function next(atTime) {
    const { day, time } = clock();
    return time <= atTime ? day : dayShift(day, 1);
  }
  function defaults(id) {
    run(
      "INSERT INTO plans VALUES(?,'result','08:00',1,?)",
      id,
      dayShift(clock().day, 1),
    );
    run(
      "INSERT INTO plans VALUES(?,'progress','20:00',1,?)",
      id,
      next('20:00'),
    );
  }
  function plans(id) {
    return all(
      'SELECT kind,atTime,enabled,due FROM plans WHERE seat=? ORDER BY kind DESC',
      id,
    );
  }
  function schedule(m, b) {
    ok(
      ['result', 'progress'].includes(b.kind) &&
        typeof b.atTime === 'string' &&
        /^([01]\d|2[0-3]):[0-5]\d$/.test(b.atTime) &&
        typeof b.enabled === 'boolean',
      '请设置有效的汇报时间',
    );
    const due = next(b.atTime);
    run(
      'UPDATE plans SET enabled=?,atTime=?,due=? WHERE seat=? AND kind=?',
      Number(b.enabled),
      b.atTime,
      b.kind === 'result' && due <= m.since ? dayShift(m.since, 1) : due,
      m.id,
      b.kind,
    );
    return plans(m.id);
  }
  function capture(m, kind, day, card) {
    run(
      `INSERT OR IGNORE INTO dispatch_cards(dispatch,version,card)
      SELECT id,version,? FROM dispatches WHERE seat=? AND day=? AND kind=?
      ON CONFLICT(dispatch) DO UPDATE SET version=excluded.version,card=excluded.card
      WHERE dispatch_cards.version<excluded.version`,
      JSON.stringify(card),
      m.id,
      day,
      kind,
    );
  }
  function write(m, kind, day, atTime, update = false) {
    const result = byDate(m.contest, day);
    if (result.status === 'waiting') return;
    const spec = JSON.parse(find(m.contest).definition);
    const line =
      spec.mode === 'together'
        ? result.board.every((p) => p.value > 0)
          ? '今天大家都出门了'
          : '还差 ' +
            result.board.filter((p) => !p.value).length +
            ' 人一起完成'
        : reportLine(spec, result, m.uid);
    const table = result.board
      .map((p) => (p.id === m.uid ? '你' : p.name) + ' ' + units(spec, p.value))
      .join(' · ');
    const text = line + '\n' + table;
    if (update) {
      run(
        'UPDATE dispatches SET text=?,seen=0,version=version+1 WHERE seat=? AND kind=? AND day=? AND text<>?',
        text,
        m.id,
        kind,
        day,
        text,
      );
    } else
      run(
        'INSERT OR IGNORE INTO dispatches(seat,kind,day,text,atTime) VALUES(?,?,?,?,?)',
        m.id,
        kind,
        day,
        text,
        atTime,
      );
    const card = bulletin(spec, result, m.uid, kind);
    // Cooperative play is about completing a shared goal, never beating a peer.
    if (spec.mode === 'together') card.headline = line;
    capture(m, kind, day, card);
  }
  function revise(id, day) {
    if (day >= clock().day) return;
    for (const m of all(
      "SELECT s.* FROM seats s JOIN dispatches d ON d.seat=s.id WHERE s.contest=? AND s.ended IS NULL AND d.kind='result' AND d.day=?",
      id,
      day,
    ))
      write(m, 'result', day, null, true);
  }
  // Replace a pending snapshot, but only wake the player's agent on a real change of leader.
  function moment(c, spec, before, after) {
    if (after.missing.length || after.board.length < 2) return;
    const changed =
      !before.missing.length &&
      after.leaders.length === 1 &&
      (!before.leaders.includes(after.leaders[0]) || before.leaders.length > 1);
    for (const m of all(
      `SELECT s.* FROM seats s JOIN plans p ON s.id=p.seat WHERE s.contest=? AND s.ended IS NULL AND p.enabled=1 AND p.kind='progress'`,
      c.id,
    )) {
      const existing = get(
        "SELECT * FROM dispatches WHERE seat=? AND kind='change' AND day=?",
        m.id,
        after.day,
      );
      if (!changed && !existing) continue;
      if (
        !changed &&
        existing &&
        get(
          'SELECT 1 FROM agent_receipts WHERE dispatch=? AND version=?',
          existing.id,
          existing.version,
        )
      )
        continue;
      const hint = chase(spec, after, m.uid);
      const mine = after.leaders.includes(m.uid);
      const text =
        (after.leaders.length === 1
          ? (mine ? '你' : after.board[0].name) +
            '反超了，领先 ' +
            units(spec, after.gap)
          : '现在并列第一') +
        '\n' +
        (hint || reportLine(spec, after, m.uid));
      run(
        `INSERT INTO dispatches(seat,kind,day,text,atTime) VALUES(?,'change',?,?,?)
      ON CONFLICT(seat,kind,day) DO UPDATE SET text=excluded.text,atTime=excluded.atTime,version=version+1,seen=0 WHERE text<>excluded.text`,
        m.id,
        after.day,
        text,
        clock().time,
      );
      capture(m, 'change', after.day, bulletin(spec, after, m.uid, 'change'));
    }
  }
  function tick() {
    const { day, time } = clock();
    const jobs = all(
      `SELECT s.*,p.kind,p.atTime,p.due,w.start,w.last FROM plans p JOIN seats s ON s.id=p.seat JOIN contests c ON s.contest=c.id LEFT JOIN weeks w ON w.contest=c.id
  WHERE p.enabled=1 AND s.ended IS NULL AND c.closed IS NULL AND (p.due<? OR (p.due=? AND p.atTime<=?))`,
      day,
      day,
      time,
    );
    for (const j of jobs) {
      let d = j.due;
      // Never deliver an obsolete progress prompt. Catch up every missed final.
      if (j.kind === 'progress' && d < day) d = day;
      while (d < day || (d === day && j.atTime <= time)) {
        const target = j.kind === 'result' ? dayShift(d, -1) : d;
        if (
          target >= (j.start || j.since) &&
          (!j.last ||
            target < j.last ||
            (target === j.last && j.kind === 'progress'))
        )
          write(j, j.kind, target, j.atTime);
        d = dayShift(d, 1);
      }
      run('UPDATE plans SET due=? WHERE seat=? AND kind=?', d, j.id, j.kind);
    }
  }
  function latest(seat) {
    const row = get(
      `SELECT d.*, k.card,s.contest FROM dispatches d
      JOIN seats s ON s.id=d.seat
      JOIN dispatch_cards k ON k.dispatch=d.id AND k.version=d.version
      WHERE d.seat=? ORDER BY d.id DESC LIMIT 1`,
      seat,
    );
    if (!row) return null;
    const { day, label, headline, hint, detail } = cardFor(row);
    return { day, label, headline, hint, detail };
  }
  function list(uid, agent) {
    return all(
      `SELECT d.id,d.kind,d.day,d.text,d.atTime,d.seen,d.version,s.contest,c.definition,n.agent,n.note,k.card FROM dispatches d LEFT JOIN dispatch_cards k ON k.dispatch=d.id AND k.version=d.version LEFT JOIN report_notes n ON d.id=n.dispatch AND n.version=d.version JOIN seats s ON s.id=d.seat JOIN contests c ON c.id=s.contest WHERE s.uid=? AND s.ended IS NULL AND (? IS NULL OR s.tracking=?) ORDER BY d.id DESC`,
      uid,
      agent?.id ?? null,
      agent?.id ?? null,
    ).map(({ definition, ...rest }) => ({
      ...rest,
      card: cardFor(rest),
      title: JSON.parse(definition).title,
    }));
  }
  function annotate(agent, b) {
    const item = list(agent.uid, agent).find((x) => x.id === b.report);
    ok(item, '找不到这份战报', 403);
    ok(
      !get(
        'SELECT read_only FROM seats WHERE uid=? AND contest=? AND ended IS NULL',
        agent.uid,
        item.contest,
      )?.read_only,
      '本场未授权写点评',
      403,
    );
    ok(item.version === b.version, '成绩已更正，请重新查看战报', 409);
    const note = line(b.note, 240);
    const old = get('SELECT * FROM report_notes WHERE dispatch=?', item.id);
    if (
      old?.version === item.version &&
      old.note === note &&
      old.agent === agent.name
    )
      return { ok: true };
    run(
      'INSERT OR REPLACE INTO report_notes VALUES (?,?,?,?)',
      item.id,
      item.version,
      agent.name,
      note,
    );
    run('UPDATE dispatches SET seen=0 WHERE id=?', item.id);
    return { ok: true };
  }
  const markRead = (uid) =>
    run(
      'UPDATE dispatches SET seen=1 WHERE seen=0 AND seat IN (SELECT id FROM seats WHERE uid=?)',
      uid,
    );
  return {
    tick,
    capture,
    latest,
    moment,
    annotate,
    defaults,
    plans,
    schedule,
    revise,
    list,
    markRead,
  };
}
