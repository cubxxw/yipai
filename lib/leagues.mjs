import { weeks } from './weeks.mjs';
import { line, requireOK as ok } from '../public/shared/rules.mjs';
import {
  sports,
  localClock,
  dayShift,
  rank,
  outcome,
  reportLine,
} from '../public/shared/competition.mjs';
import { automation } from './automation.mjs';
import { createReporter } from './reporter.mjs';

const specFor = (b) => {
  ok(Object.hasOwn(sports, b.kind) || b.kind === 'custom', '请选择比赛类型');
  if (b.kind === 'custom') {
    ok(['high', 'low'].includes(b.direction), '请选择胜负规则');
    return {
      kind: 'custom',
      title: line(b.title, 24),
      unit: line(b.unit, 8),
      direction: b.direction,
      scale: 100,
      label: '成绩',
    };
  }
  const def = sports[b.kind];
  return {
    ...def,
    kind: b.kind,
    title: b.title ? line(b.title, 24) : def.title,
    direction: 'high',
    scale: def.scale || 1,
  };
};
function scaled(spec, value) {
  ok(
    Number.isFinite(value) && value >= 0 && (!spec.max || value <= spec.max),
    '请输入有效的非负数' + (spec.max ? '，最多 ' + spec.max + ' 分钟' : ''),
  );
  const amount = Math.round(value * spec.scale);
  ok(
    Number.isSafeInteger(amount) && amount / spec.scale === value,
    spec.scale === 1 ? '请输入整数' : '最多保留两位小数',
  );
  return amount;
}

export function leagues({ db, run, get, all, user, ident, key, linked, now }) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS contests(id TEXT PRIMARY KEY,owner TEXT,definition TEXT,created TEXT,stamp TEXT,access TEXT UNIQUE,closed TEXT,UNIQUE(owner,stamp));
 CREATE TABLE IF NOT EXISTS seats(id INTEGER PRIMARY KEY,contest TEXT,uid TEXT,since TEXT,ended TEXT,tracking TEXT,read_only INTEGER NOT NULL DEFAULT 0);
 CREATE UNIQUE INDEX IF NOT EXISTS seat_open ON seats(contest,uid) WHERE ended IS NULL;
 CREATE INDEX IF NOT EXISTS seats_person ON seats(uid,ended);
 CREATE TABLE IF NOT EXISTS invitations(contest TEXT,uid TEXT,PRIMARY KEY(contest,uid));
 CREATE TABLE IF NOT EXISTS readings(contest TEXT,uid TEXT,day TEXT,amount INTEGER,revision INTEGER,source TEXT,changed INTEGER,PRIMARY KEY(contest,uid,day));
 CREATE TABLE IF NOT EXISTS suggested(contest TEXT PRIMARY KEY,agent TEXT,targets TEXT);
 CREATE TABLE IF NOT EXISTS access_social(uid TEXT PRIMARY KEY,agent TEXT);
 `);
  // Existing, explicit grants retain their previous capabilities.
  if (!all('PRAGMA table_info(seats)').some((c) => c.name === 'read_only'))
    db.exec(
      'ALTER TABLE seats ADD COLUMN read_only INTEGER NOT NULL DEFAULT 0',
    );
  const clock = () => localClock(now());
  const find = (id) => get('SELECT * FROM contests WHERE id=?', id);
  const seat = (id, uid) =>
    get(
      'SELECT * FROM seats WHERE contest=? AND uid=? AND ended IS NULL',
      id,
      uid,
    );
  const active = (id) =>
    all(
      'SELECT * FROM seats WHERE contest=? AND ended IS NULL ORDER BY id',
      id,
    );
  function requireSeat(id, uid, agent, write = false) {
    const m = seat(id, uid);
    ok(m && (!agent || m.tracking === agent.id), '没有这场比赛的访问权限', 403);
    ok(!agent || !write || !m.read_only, '本场仅授权查看战报与排名', 403);
    return m;
  }
  function byDate(id, day) {
    const c = find(id),
      def = JSON.parse(c.definition);
    const rows = all(
      `SELECT s.uid,r.amount,r.source,r.revision FROM seats s LEFT JOIN readings r
   ON r.contest=s.contest AND r.uid=s.uid AND r.day=? WHERE s.contest=? AND s.since<=? AND (s.ended IS NULL OR s.ended>?) ORDER BY s.id`,
      day,
      id,
      day,
      day,
    ).map((r) => ({
      ...ident(user(r.uid)),
      value: r.amount == null ? null : r.amount / def.scale,
      source: r.source,
      revision: r.revision ?? 0,
    }));
    return outcome(def, day, clock().day, rows);
  }
  const reporter = createReporter({ db, get, all, run, clock, byDate, find });
  const weekly = weeks({
    db,
    run,
    get,
    all,
    clock,
    key,
    find,
    active,
    newSeat,
    seat,
    byDate,
    reporter,
    user,
    ident,
  });
  const auto = automation({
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
  });
  function overview(c) {
    return {
      id: c.id,
      owner: ident(user(c.owner)),
      spec: JSON.parse(c.definition),
      count: active(c.id).length,
      closed: c.closed,
    };
  }
  function newSeat(id, uid, tracking, readOnly = false) {
    const d = clock().day;
    const row = run(
      'INSERT INTO seats(contest,uid,since,tracking,read_only) VALUES(?,?,?,?,?)',
      id,
      uid,
      d,
      tracking ?? null,
      tracking && readOnly ? 1 : 0,
    );
    run('DELETE FROM invitations WHERE contest=? AND uid=?', id, uid);
    reporter.defaults(row.lastInsertRowid);
    if (tracking) auto.grant(row.lastInsertRowid, tracking);
  }
  function checkedAgent(uid, tracking) {
    if (!tracking) return null;
    ok(
      typeof tracking === 'string' &&
        get('SELECT 1 FROM agents WHERE uid=? AND id=?', uid, tracking),
      '连接已更换，请重新确认 Agent',
      409,
    );
    return tracking;
  }
  function friends(uid) {
    return all(
      'SELECT a,b FROM connections WHERE accepted=1 AND (a=? OR b=?)',
      uid,
      uid,
    ).map((x) => ident(user(x.a === uid ? x.b : x.a)));
  }
  function invite(c, uid, targets) {
    ok(c.owner === uid && !c.closed, '只有发起人可以邀请', 403);
    ok(Array.isArray(targets), '请选择朋友');
    for (const other of new Set(targets)) {
      ok(
        typeof other === 'string' &&
          other !== uid &&
          linked(uid, other)?.accepted,
        '只能定向邀请自己的好友',
        403,
      );
      if (!seat(c.id, other))
        run('INSERT OR IGNORE INTO invitations VALUES(?,?)', c.id, other);
    }
  }
  function create(uid, b, agent) {
    const stamp = line(b.stamp, 80);
    const old = get(
      'SELECT id FROM contests WHERE owner=? AND stamp=?',
      uid,
      stamp,
    );
    if (old) return { id: old.id };
    const id = key(),
      spec = specFor(b);
    if (b.mode !== undefined) {
      ok(
        ['wins', 'total', 'together'].includes(b.mode) &&
          (b.mode !== 'together' || b.kind === 'walk'),
        '请选择每周的计分规则',
      );
      spec.mode = b.mode;
    }
    run(
      'INSERT INTO contests VALUES(?,?,?,?,?,NULL,NULL)',
      id,
      uid,
      JSON.stringify(spec),
      clock().day,
      stamp,
    );
    if (spec.mode) run('INSERT INTO weeks(contest) VALUES(?)', id);
    newSeat(id, uid, agent ? null : checkedAgent(uid, b.tracking));
    if (agent && b.friends?.length) {
      ok(
        Array.isArray(b.friends) &&
          b.friends.every(
            (other) =>
              typeof other === 'string' && linked(uid, other)?.accepted,
          ),
        '只能提议已成为好友的玩家',
      );
      run(
        'INSERT INTO suggested VALUES(?,?,?)',
        id,
        agent.id,
        JSON.stringify([...new Set(b.friends)]),
      );
    }
    if (!agent) invite(find(id), uid, b.friends || []);
    return { id };
  }
  function activeDays(id, from, end) {
    // Only dates where at least one person recorded anything need their own stored history row.
    return all(
      'SELECT DISTINCT day FROM readings WHERE contest=? AND day>=? AND day<? ORDER BY day DESC',
      id,
      from,
      end,
    ).map((r) => r.day);
  }
  function detail(id, uid, agent) {
    const m = requireSeat(id, uid, agent),
      c = find(id);
    const { day } = clock(),
      end = c.closed || day;
    const summary = overview(c);
    const series = weekly.result(c, uid);
    const today = series?.today || byDate(id, end);
    const results = series ? [] : activeDays(id, c.created, end);
    const yesterday = dayShift(end, -1);
    if (!series && m.since <= yesterday && !results.includes(yesterday))
      results.unshift(yesterday);
    const completed = results
      .map((d) => byDate(id, d))
      .filter((x) => x.board.length > 1);
    const history = completed.filter((x) => x.day >= m.since);
    const totals = today.board.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      value: 0,
      losses: 0,
      draws: 0,
    }));
    for (const past of completed) {
      if (!['settled', 'draw'].includes(past.status)) continue;
      for (const p of totals) {
        if (!past.board.some((x) => x.id === p.id)) continue;
        if (!past.leaders.includes(p.id)) p.losses++;
        else if (past.status === 'draw') p.draws++;
        else p.value++;
      }
    }
    const pending =
      uid === c.owner && !agent
        ? all('SELECT uid FROM invitations WHERE contest=?', id).map((r) =>
            ident(user(r.uid)),
          )
        : [];
    const suggested =
      c.owner === uid && !agent
        ? JSON.parse(
            get('SELECT targets FROM suggested WHERE contest=?', id)?.targets ||
              '[]',
          )
        : [];
    return {
      ...summary,
      suggested,
      since: m.since,
      today,
      history,
      standings: rank(totals),
      ...(series
        ? { ...series, messages: agent ? undefined : weekly.messages(id) }
        : {}),
      pending,
      tracking: !!m.tracking,
      readOnly: !!(m.tracking && m.read_only),
      automation: auto.status(m),
      latest: reporter.latest(m.id),
      plans: reporter.plans(m.id),
      ...(uid === c.owner && !agent && c.access ? { access: c.access } : {}),
    };
  }
  function home(uid, agent, fast = false) {
    const mine = all(
      'SELECT c.*,s.tracking FROM contests c JOIN seats s ON s.contest=c.id WHERE s.uid=? AND s.ended IS NULL AND c.closed IS NULL ORDER BY c.rowid DESC',
      uid,
    );
    const live = mine
      .filter((c) => !agent || c.tracking === agent.id)
      .map((c) => {
        const series = weekly.result(c, uid);
        const today = series?.today || byDate(c.id, clock().day);
        return {
          ...overview(c),
          ...(series ? { week: series.week, standings: series.standings } : {}),
          today,
          tracking: !!c.tracking,
          summary: reportLine(JSON.parse(c.definition), today, uid),
        };
      });
    const invited = agent
      ? []
      : all(
          'SELECT c.* FROM contests c JOIN invitations i ON i.contest=c.id WHERE i.uid=? AND c.closed IS NULL',
          uid,
        )
          .filter((c) => weekly.open(c.id))
          .map(overview);
    const archive = fast
      ? []
      : all(
          `SELECT c.* FROM contests c JOIN weeks w ON w.contest=c.id JOIN seats s ON s.contest=c.id WHERE w.settled=1 AND s.uid=? AND s.ended IS NULL AND (? IS NULL OR s.tracking=?) ORDER BY w.last DESC,c.rowid DESC`,
          uid,
          agent?.id ?? null,
          agent?.id ?? null,
        ).map((c) => {
          const { week, standings } = weekly.result(c, uid);
          return { ...overview(c), week, standings };
        });
    return {
      clock: clock(),
      live,
      invited,
      archive,
      reports: fast ? [] : reporter.list(uid, agent),
      social: !!get('SELECT 1 FROM access_social WHERE uid=?', uid),
    };
  }
  function record(uid, b, agent) {
    const m = requireSeat(b.id, uid, agent, true),
      c = find(b.id);
    const { day } = clock(),
      d = b.day;
    ok(
      !c.closed &&
        typeof d === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(d) &&
        d >= m.since &&
        d <= day &&
        Number.isFinite(Date.parse(d)) &&
        dayShift(d, 0) === d,
      '日期不在参赛期间',
    );
    // A foregrounded tab may still show yesterday's “today” button.
    // Explicit historical corrections keep their original date.
    ok(
      !b.todayOnly || d === day,
      '日期已经更新，请刷新后确认今天的成绩。',
      409,
    );
    weekly.checkDay(c.id, d);
    ok(byDate(c.id, d).board.length >= 2, '至少两人加入才能记录');
    const spec = JSON.parse(c.definition);
    const amount = scaled(spec, b.value);
    const before = spec.mode && d === day ? byDate(c.id, d) : null;
    const old = get(
      'SELECT * FROM readings WHERE contest=? AND uid=? AND day=?',
      b.id,
      uid,
      d,
    );
    if (old?.amount === amount) return byDate(b.id, d);
    ok(
      (b.revision ?? 0) === (old?.revision ?? 0),
      '记录已更新，请重新查看后再修改。',
      409,
    );
    run(
      `INSERT INTO readings VALUES(?,?,?,?,?,?,?) ON CONFLICT(contest,uid,day) DO UPDATE SET amount=excluded.amount,revision=excluded.revision,source=excluded.source,changed=excluded.changed`,
      b.id,
      uid,
      d,
      amount,
      (old?.revision || 0) + 1,
      agent ? 'Agent · ' + agent.name : '本人',
      Number(now()),
    );
    reporter.revise(c.id, d);
    const updated = byDate(b.id, d);
    if (before && spec.mode === 'wins')
      reporter.moment(c, spec, before, updated);
    return updated;
  }
  function preview(uid, token) {
    const c = get(
      'SELECT * FROM contests WHERE access=? AND closed IS NULL',
      token,
    );
    ok(
      c && (seat(c.id, uid) || weekly.open(c.id)),
      '邀请已过期，向朋友发起一场新比赛吧',
      404,
    );
    return { ...overview(c), joined: !!seat(c.id, uid) };
  }
  function social(uid, agent) {
    return !!get(
      'SELECT 1 FROM access_social WHERE uid=? AND agent=?',
      uid,
      agent.id,
    );
  }
  function command(uid, op, b) {
    const id = b.id;
    if (op === 'create') return create(uid, b);
    if (op === 'record') return record(uid, b);
    if (op === 'social') {
      run(
        'DELETE FROM suggested WHERE contest IN (SELECT id FROM contests WHERE owner=?)',
        uid,
      );
      run('DELETE FROM access_social WHERE uid=?', uid);
      if (b.on) {
        const a = get('SELECT id FROM agents WHERE uid=?', uid);
        ok(a, '请先连接 Agent');
        run('INSERT INTO access_social VALUES(?,?)', uid, a.id);
      }
      return { ok: true };
    }
    if (op === 'read') {
      reporter.markRead(uid);
      return { ok: true };
    }
    const c = find(id);
    if (op === 'renew') {
      requireSeat(id, uid);
      return weekly.renew(c, uid, b);
    }
    if (op === 'track' && !b.on && c?.closed) {
      const m = requireSeat(id, uid);
      auto.grant(m.id, null);
      run('UPDATE seats SET tracking=NULL WHERE id=?', m.id);
      run(
        'UPDATE week_votes SET tracking=NULL WHERE contest=? AND uid=?',
        id,
        uid,
      );
      return { ok: true };
    }
    ok(c && !c.closed, '比赛已结束或不存在', 404);
    if (['join', 'invite'].includes(op) || (op === 'link' && !b.off))
      ok(weekly.open(id), '首日已过，名单已确定', 409);
    if (op === 'join' || op === 'decline') {
      if (seat(id, uid)) return { id };
      const personal = get(
        'SELECT * FROM invitations WHERE contest=? AND uid=?',
        id,
        uid,
      );
      ok(
        personal || (c.access && c.access === b.access),
        '请使用有效邀请',
        403,
      );
      if (op === 'join') {
        newSeat(id, uid, checkedAgent(uid, b.tracking));
        if (weekly.row(id)) weekly.start(id);
      } else run('DELETE FROM invitations WHERE contest=? AND uid=?', id, uid);
      return { id };
    }
    const m = requireSeat(id, uid);
    if (op === 'say') return weekly.say(id, uid, b);
    if (op === 'plans') {
      ok(
        Array.isArray(b.plans) &&
          b.plans.length === 2 &&
          ['progress', 'result'].every((kind) =>
            b.plans.some((p) => p?.kind === kind),
          ),
        '请分别设置进度和结果',
      );
      for (const p of b.plans) reporter.schedule(m, p);
      return reporter.plans(m.id);
    }
    if (op === 'schedule') return reporter.schedule(m, b);
    if (op === 'track') {
      const a = get('SELECT id FROM agents WHERE uid=?', uid);
      ok(!b.on || a, '请先连接你的 Agent');
      const tracking = b.on ? a.id : null;
      if (m.tracking !== tracking) auto.grant(m.id, tracking);
      ok(
        b.readOnly === undefined || typeof b.readOnly === 'boolean',
        '请选择授权范围',
      );
      const readOnly = b.readOnly ?? (m.tracking === tracking && !!m.read_only);
      run(
        'UPDATE seats SET tracking=?,read_only=? WHERE id=?',
        tracking,
        tracking && readOnly ? 1 : 0,
        m.id,
      );
      return { ok: true };
    }
    if (op === 'leave' && c.owner !== uid) {
      run(
        'UPDATE seats SET ended=?,tracking=NULL WHERE id=?',
        clock().day,
        m.id,
      );
      run(
        'DELETE FROM readings WHERE contest=? AND uid=? AND day=?',
        id,
        uid,
        clock().day,
      );
      if (weekly.row(id) && active(id).length < 2) {
        run(
          'UPDATE contests SET closed=?,access=NULL WHERE id=?',
          clock().day,
          id,
        );
        run('DELETE FROM invitations WHERE contest=?', id);
      }
      return { ok: true };
    }
    ok(c.owner === uid, '仅发起人可以操作', 403);
    if (op === 'invite') {
      if (b.tracking) {
        checkedAgent(uid, b.tracking);
        if (m.tracking !== b.tracking) {
          auto.grant(m.id, b.tracking);
          run('UPDATE seats SET tracking=? WHERE id=?', b.tracking, m.id);
        }
      }
      invite(c, uid, b.friends);
      run('DELETE FROM suggested WHERE contest=?', id);
    } else if (op === 'link') {
      const access = b.off ? null : c.access || key();
      run('UPDATE contests SET access=? WHERE id=?', access, id);
      return { id, access };
    } else if (op === 'end') {
      run(
        'UPDATE contests SET closed=?,access=NULL WHERE id=?',
        clock().day,
        id,
      );
      run('DELETE FROM invitations WHERE contest=?', id);
    } else ok(false, '未知操作');
    return { ok: true };
  }
  function disconnect(uid) {
    run(
      'DELETE FROM suggested WHERE contest IN (SELECT id FROM contests WHERE owner=?)',
      uid,
    );
    run('DELETE FROM access_social WHERE uid=?', uid);
    run('UPDATE week_votes SET tracking=NULL WHERE uid=?', uid);
    run('UPDATE seats SET tracking=NULL WHERE uid=?', uid);
  }
  return {
    auto,
    weekly,
    home,
    detail,
    preview,
    command,
    reporter,
    clock,
    disconnect,
    requireSeat,
    record,
    create,
    social,
    friends,
    find,
  };
}
