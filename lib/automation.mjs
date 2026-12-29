import { cardFor } from './bulletin.mjs';
import { requireOK as ok } from '../public/shared/rules.mjs';
import {
  chase,
  dayShift,
  localClock,
  reportLine,
} from '../public/shared/competition.mjs';

// A sync uses the same transaction and rules as an interactive score update.
// Only the paired player's explicitly tracked seats participate.
export function automation({
  db,
  get,
  all,
  run,
  clock,
  now,
  requireSeat,
  find,
  byDate,
  home,
  record,
  reporter,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS agent_activity(
   seat INTEGER PRIMARY KEY,agent TEXT,after_id INTEGER,checked INTEGER,synced INTEGER,day TEXT,place INTEGER);
 CREATE TABLE IF NOT EXISTS agent_imports(
   seat INTEGER,day TEXT,agent TEXT,observed INTEGER,revision INTEGER,PRIMARY KEY(seat,day));
 CREATE TABLE IF NOT EXISTS agent_receipts(
   dispatch INTEGER,agent TEXT,version INTEGER,received_at INTEGER,PRIMARY KEY(dispatch,agent));
 INSERT OR IGNORE INTO agent_activity(seat,agent,after_id)
 SELECT id,tracking,COALESCE((SELECT MAX(id) FROM dispatches),0) FROM seats WHERE tracking IS NOT NULL;
 `);
  if (
    !all('PRAGMA table_info(agent_receipts)').some(
      (c) => c.name === 'received_at',
    )
  )
    db.exec('ALTER TABLE agent_receipts ADD COLUMN received_at INTEGER');
  function grant(seat, agent) {
    run('DELETE FROM agent_activity WHERE seat=?', seat);
    if (agent)
      run(
        'INSERT INTO agent_activity(seat,agent,after_id) VALUES(?,?,COALESCE((SELECT MAX(id) FROM dispatches),0))',
        seat,
        agent,
      );
  }
  function status(m) {
    if (!m.tracking) return null;
    const state = get(
      'SELECT checked,synced FROM agent_activity WHERE seat=? AND agent=?',
      m.id,
      m.tracking,
    );
    const agent = { id: m.tracking, uid: m.uid };
    const receipt = get(
      `SELECT MAX(r.received_at) AS time FROM agent_receipts r
      JOIN dispatches d ON d.id=r.dispatch JOIN agent_activity a ON a.seat=d.seat
      WHERE d.seat=? AND d.id>a.after_id AND r.agent=?`,
      m.id,
      m.tracking,
    );
    return {
      checked: state?.checked ?? null,
      synced: state?.synced ?? null,
      pending: pending(agent, m.contest).length,
      lastAck: receipt.time ?? null,
    };
  }
  function ingest(agent, b) {
    ok(
      b && typeof b.id === 'string' && typeof b.day === 'string',
      '请指定比赛和日期',
    );
    const m = requireSeat(b.id, agent.uid, agent, true);
    const race = find(b.id);
    ok(!race.closed, '比赛已结束', 403);
    const spec = JSON.parse(race.definition);
    ok(b.kind === spec.kind && b.unit === spec.unit, '项目或单位不符');
    ok(
      typeof b.asOf === 'string' &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(
          b.asOf,
        ),
      '需要带时区的采集时间',
    );
    const observed = Date.parse(b.asOf);
    ok(
      Number.isFinite(observed) &&
        observed <= Number(now()) &&
        localClock(observed).day >= b.day,
      '采集时间不在有效范围',
    );
    const old = get(
      'SELECT revision,source FROM readings WHERE contest=? AND uid=? AND day=?',
      b.id,
      agent.uid,
      b.day,
    );
    const prev = get(
      'SELECT * FROM agent_imports WHERE seat=? AND day=?',
      m.id,
      b.day,
    );
    if (old) {
      if (
        old.source === '本人' ||
        prev?.agent !== agent.id ||
        prev.revision !== old.revision
      )
        return { status: 'protected', revision: old.revision };
      if (observed < prev.observed)
        return { status: 'stale', revision: old.revision };
      const current = byDate(b.id, b.day).board.find((p) => p.id === agent.uid);
      ok(current, '日期不在参赛期间');
      if (observed === prev.observed)
        ok(current.value === b.value, '同一采集时刻的数值冲突', 409);
      if (
        spec.kind !== 'custom' &&
        b.value < current.value &&
        b.correction !== true
      )
        return { status: 'needs_correction', revision: old.revision };
    }
    const result = record(
      agent.uid,
      { id: b.id, day: b.day, value: b.value, revision: old?.revision ?? 0 },
      agent,
    );
    const mine = result.board.find((p) => p.id === agent.uid);
    run(
      'INSERT OR REPLACE INTO agent_imports VALUES(?,?,?,?,?)',
      m.id,
      b.day,
      agent.id,
      observed,
      mine.revision,
    );
    if (mine.revision !== old?.revision)
      run(
        'UPDATE agent_activity SET synced=? WHERE seat=? AND agent=?',
        Number(now()),
        m.id,
        agent.id,
      );
    return {
      status: mine.revision === old?.revision ? 'unchanged' : 'written',
      revision: mine.revision,
      place: mine.place,
    };
  }
  function pending(agent, contest = null) {
    const { day } = clock();
    return all(
      `SELECT d.id,d.version,d.day,d.kind,d.text,d.atTime,s.contest,c.definition,k.card
     FROM dispatches d LEFT JOIN dispatch_cards k ON k.dispatch=d.id AND k.version=d.version JOIN seats s ON s.id=d.seat JOIN contests c ON c.id=s.contest
     JOIN agent_activity a ON a.seat=s.id AND a.agent=s.tracking
     LEFT JOIN weeks w ON w.contest=s.contest
     JOIN plans p ON p.seat=s.id AND p.kind=CASE WHEN d.kind='change' THEN 'progress' ELSE d.kind END AND p.enabled=1
     LEFT JOIN agent_receipts r ON r.dispatch=d.id AND r.agent=a.agent
     WHERE (? IS NULL OR s.contest=?) AND s.uid=? AND s.tracking=? AND s.ended IS NULL AND (c.closed IS NULL OR (w.settled=1 AND d.kind='result' AND d.day=w.last))
       AND d.id>a.after_id AND (d.kind='result' OR d.day=?)
       AND (r.version IS NULL OR r.version<d.version) ORDER BY d.id`,
      contest,
      contest,
      agent.uid,
      agent.id,
      day,
    ).map(({ definition, ...d }) => ({
      ...d,
      card: cardFor(d),
      title: JSON.parse(definition).title,
      key: d.id + '.' + d.version,
      corrected: d.kind !== 'change' && d.version > 1,
      open: '#/race/' + d.contest,
    }));
  }
  function ack(agent, b) {
    ok(
      Array.isArray(b.keys) && b.keys.every((k) => typeof k === 'string'),
      '请提供已送达的战报编号',
    );
    const available = new Map(pending(agent).map((d) => [d.key, d]));
    const accepted = [],
      skipped = [];
    for (const key of new Set(b.keys)) {
      const item = available.get(key);
      if (!item) {
        skipped.push(key);
        continue;
      }
      run(
        'INSERT OR REPLACE INTO agent_receipts(dispatch,agent,version,received_at) VALUES(?,?,?,?)',
        item.id,
        agent.id,
        item.version,
        Number(now()),
      );
      accepted.push(key);
    }
    return { accepted, skipped };
  }
  function sync(agent, { readings = [], ids }) {
    ok(
      ids === undefined ||
        (Array.isArray(ids) && ids.every((id) => typeof id === 'string')),
      '请提供比赛 ID 列表',
    );
    const scoped = (id) => ids === undefined || ids.includes(id);
    ok(Array.isArray(readings), '需要日总数列表');
    const outcomes = readings.map((reading, index) => {
      db.exec('SAVEPOINT sample');
      try {
        ok(scoped(reading?.id), '本次调度不包含这场比赛', 403);
        const outcome = ingest(agent, reading);
        db.exec('RELEASE sample');
        return { index, ...outcome };
      } catch (e) {
        db.exec('ROLLBACK TO sample; RELEASE sample');
        if (!e.status) throw e;
        return { index, status: 'rejected', reason: e.message };
      }
    });
    const { live, clock: stamp } = home(agent.uid, agent, true);
    const jobs = live
      .filter((c) => scoped(c.id))
      .map((c) => {
        const m = requireSeat(c.id, agent.uid, agent);
        const before = get(
          'SELECT day,place FROM agent_activity WHERE seat=? AND agent=?',
          m.id,
          agent.id,
        );
        const mine = c.today.board.find((p) => p.id === agent.uid);
        const change =
          before?.day === stamp.day && before.place && mine?.place
            ? before.place - mine.place
            : null;
        run(
          'UPDATE agent_activity SET checked=?,day=?,place=? WHERE seat=? AND agent=?',
          Number(now()),
          stamp.day,
          mine?.place ?? null,
          m.id,
          agent.id,
        );
        const yesterday = dayShift(stamp.day, -1);
        const days = [];
        if (c.count >= 2 && (!c.week || c.week.state === 'playing'))
          days.push(stamp.day);
        const last = m.since <= yesterday ? byDate(c.id, yesterday) : null;
        const spec = c.spec;
        const previous =
          last && last.board.length >= 2
            ? {
                day: yesterday,
                status: last.status,
                summary: reportLine(spec, last, agent.uid),
                value:
                  last.board.find((p) => p.id === agent.uid)?.value ?? null,
              }
            : null;
        if (previous && c.week?.state !== 'final') days.push(yesterday);
        return {
          id: c.id,
          title: spec.title,
          kind: spec.kind,
          unit: spec.unit,
          direction: spec.direction,
          readOnly: !!m.read_only,
          days: m.read_only ? [] : days,
          ...(c.week
            ? { week: c.week, standings: c.standings, open: '#/race/' + c.id }
            : {}),
          previous,
          plans: reporter
            .plans(m.id)
            .filter((p) => p.enabled)
            .map(({ kind, atTime, due }) => ({ kind, atTime, due })),
          score: {
            value: mine?.value ?? null,
            place: mine?.place ?? null,
            change,
            players: c.count,
            leader: c.today.board[0]?.value ?? null,
            missing: c.today.missing.length,
            gap:
              mine?.value == null
                ? null
                : Number(
                    Math.abs(mine.value - c.today.board[0].value).toFixed(2),
                  ),
            summary: c.summary,
            hint:
              !c.week || (c.week.state === 'playing' && c.week.mode === 'wins')
                ? chase(spec, c.today, agent.uid)
                : '',
          },
        };
      });
    return {
      clock: stamp,
      me: agent.uid,
      jobs,
      outcomes,
      deliveries: pending(agent).filter((d) => scoped(d.contest)),
    };
  }
  return { sync, ack, grant, status };
}
