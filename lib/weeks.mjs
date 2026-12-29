import { bulletin } from './bulletin.mjs';
// A week belongs to the game, not to a particular device or agent.
// Derive the final table from the same seven daily snapshots as the web UI.
import { dayShift, rank, units } from '../public/shared/competition.mjs';
import { line, requireOK as ok } from '../public/shared/rules.mjs';

export function weeks({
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
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS weeks(contest TEXT PRIMARY KEY, start TEXT, last TEXT, settled INTEGER NOT NULL DEFAULT 0, previous TEXT UNIQUE, next TEXT);
 CREATE TABLE IF NOT EXISTS week_votes(contest TEXT, uid TEXT, tracking TEXT, PRIMARY KEY(contest,uid));
 CREATE TABLE IF NOT EXISTS week_messages(contest TEXT, uid TEXT, stamp TEXT, body TEXT, day TEXT, PRIMARY KEY(contest,uid,stamp));
 CREATE INDEX IF NOT EXISTS week_due ON weeks(settled,last);
 `);
  const row = (id) => get('SELECT * FROM weeks WHERE contest=?', id);
  function start(id) {
    const d = clock().day;
    run(
      'UPDATE weeks SET start=?, last=? WHERE contest=? AND start IS NULL',
      d,
      dayShift(d, 6),
      id,
    );
  }
  function phase(w) {
    if (!w?.start) return 'waiting';
    const { day, time } = clock();
    if (day <= w.last) return 'playing';
    return day === dayShift(w.last, 1) && time < '08:00' ? 'closing' : 'final';
  }
  function open(id) {
    const w = row(id);
    return !w || !w.start || (!w.previous && w.start === clock().day);
  }
  function checkDay(id, day) {
    const w = row(id);
    if (w)
      ok(
        w.start && day >= w.start && day <= w.last && phase(w) !== 'final',
        '这一天不在本周可记录的范围内',
      );
  }
  function result(c, uid) {
    const w = row(c.id);
    if (!w) return null;
    const state = c.closed && !w.settled ? 'stopped' : phase(w);
    const spec = JSON.parse(c.definition);
    const dates = w.start
      ? Array.from({ length: 7 }, (_, i) => dayShift(w.start, i))
      : [];
    const end = c.closed || clock().day;
    const last = dates.length && end > w.last ? w.last : end;
    const days = dates.filter((d) => d <= last).map((d) => byDate(c.id, d));
    const today = days.at(-1) || byDate(c.id, last);
    const finished = days.filter((x) => ['settled', 'draw'].includes(x.status));
    const total = spec.mode === 'total';
    const together = spec.mode === 'together';
    const table = rank(
      today.board.map(({ id, name, avatar }) => {
        let value = 0,
          losses = 0,
          draws = 0;
        for (const d of finished) {
          if (total)
            value += Math.round(
              d.board.find((p) => p.id === id).value * spec.scale,
            );
          else if (together) value += Number(d.board.every((p) => p.value > 0));
          else if (d.status === 'draw') draws++;
          else if (d.leaders.includes(id)) value++;
          else losses++;
        }
        return {
          id,
          name,
          avatar,
          losses,
          draws,
          value: total ? value / spec.scale : value,
        };
      }),
      total ? spec.direction : 'high',
    );
    const leaders = table.filter((p) => p.place === 1);
    const display = (p) => (p.id === uid ? '你' : p.name);
    const score = table.map((p) => p.value).join(' ∶ ');
    const champion = leaders.length === 1 ? leaders[0] : null;
    const joint = table[0]?.value || 0;
    const headline = !finished.length
      ? '本周没有完整成绩'
      : together
        ? '你们一起完成了 ' + joint + ' 天'
        : champion
          ? display(champion) + '赢了这周'
          : leaders.map(display).join('、') + ' 并列第一';
    const brief = !finished.length
      ? '没有可计分的日期'
      : together
        ? '共同出门 ' + joint + ' 天'
        : table.length === 2 && !total
          ? table[0].id === uid
            ? score
            : table[1].value + ' ∶ ' + table[0].value
          : table
              .map(
                (p) =>
                  display(p) +
                  ' ' +
                  (total ? units(spec, p.value) : p.value + ' 胜'),
              )
              .join(' · ');
    const canRenew =
      state === 'final' &&
      !w.next &&
      clock().day === dayShift(w.last, 1) &&
      today.board.length >= 2;
    const series = {
      start: w.start,
      last: w.last,
      state,
      mode: spec.mode,
      dates,
      previous: w.previous,
      next: w.next,
      completed: finished.length,
      winner: !together && finished.length ? champion?.id || null : null,
      headline: state === 'final' ? headline : null,
      brief,
      canInvite: !c.closed && open(c.id),
      canRenew,
      optedIn:
        canRenew &&
        !!get('SELECT 1 FROM week_votes WHERE contest=? AND uid=?', c.id, uid),
    };
    return {
      week: series,
      today,
      standings: table,
      history: days.slice(0, -1).reverse(),
    };
  }
  function settle() {
    const { day } = clock();
    for (const w of all(
      'SELECT w.* FROM weeks w JOIN contests c ON c.id=w.contest WHERE w.settled=0 AND w.last<? AND c.closed IS NULL',
      day,
    )) {
      if (phase(w) !== 'final') continue;
      const id = w.contest,
        c = find(id);
      run('UPDATE weeks SET settled=1 WHERE contest=?', id);
      run('UPDATE contests SET closed=?,access=NULL WHERE id=?', w.last, id);
      run('DELETE FROM invitations WHERE contest=?', id);
      for (const m of active(id)) {
        if (!reporter.plans(m.id).some((p) => p.kind === 'result' && p.enabled))
          continue;
        const { week } = result(c, m.uid);
        const text =
          week.headline +
          '\n' +
          week.brief +
          ' · ' +
          week.completed +
          ' 天计分' +
          (week.canRenew ? ' · 今天可再约一周' : '');
        run(
          "INSERT OR IGNORE INTO dispatches(seat,kind,day,text,atTime) VALUES(?,'result',?,?,'08:00')",
          m.id,
          w.last,
          text,
        );
        reporter.capture(
          m,
          'result',
          w.last,
          bulletin(null, null, m.uid, 'result', text),
        );
      }
    }
    run(
      'DELETE FROM week_votes WHERE contest IN (SELECT contest FROM weeks WHERE last<?)',
      dayShift(day, -1),
    );
  }
  function renew(c, uid, b) {
    const w = row(c.id);
    ok(w?.settled, '周赛还未结算');
    if (w.next) return { id: w.next };
    ok(clock().day === dayShift(w.last, 1), '本次复赛确认已结束，请重新邀约');
    ok(typeof b.on === 'boolean', '请选择是否再约');
    run('DELETE FROM week_votes WHERE contest=? AND uid=?', c.id, uid);
    if (!b.on) return { id: c.id };
    const me = seat(c.id, uid);
    ok(!b.tracking || me.tracking === b.tracking, '请重新确认 Agent 授权', 409);
    run('INSERT INTO week_votes VALUES(?,?,?)', c.id, uid, b.tracking || null);
    const group = active(c.id);
    const votes = all('SELECT * FROM week_votes WHERE contest=?', c.id);
    if (group.length < 2 || votes.length !== group.length) return { id: c.id };
    const next = key();
    run(
      'INSERT INTO contests VALUES(?,?,?,?,?,NULL,NULL)',
      next,
      c.owner,
      c.definition,
      clock().day,
      key(),
    );
    run('INSERT INTO weeks(contest,previous) VALUES(?,?)', next, c.id);
    run('UPDATE weeks SET next=? WHERE contest=?', next, c.id);
    for (const m of group) {
      const v = votes.find((r) => r.uid === m.uid);
      const tracking =
        v.tracking && m.tracking === v.tracking ? m.tracking : null;
      newSeat(next, m.uid, tracking, m.read_only);
      const target = seat(next, m.uid);
      for (const p of reporter.plans(m.id))
        reporter.schedule(target, { ...p, enabled: !!p.enabled });
    }
    start(next);
    run('DELETE FROM week_votes WHERE contest=?', c.id);
    return { id: next };
  }
  function messages(id) {
    return all(
      'SELECT * FROM week_messages WHERE contest=? ORDER BY rowid',
      id,
    ).map((r) => ({ from: ident(user(r.uid)), body: r.body, day: r.day }));
  }
  function say(id, uid, b) {
    const w = row(id);
    ok(w && w.start && phase(w) !== 'final', '这场比赛不能再留言');
    run(
      'INSERT OR IGNORE INTO week_messages VALUES(?,?,?,?,?)',
      id,
      uid,
      line(b.stamp, 80),
      line(b.body, 120),
      clock().day,
    );
    return { ok: true };
  }
  return {
    start,
    phase,
    open,
    row,
    checkDay,
    result,
    settle,
    renew,
    messages,
    say,
  };
}
