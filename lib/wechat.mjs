// WeChat codes are one-use. No session key, OpenID or web cookie crosses the
// Mini Program boundary. Never accept client-supplied plaintext step counts.
import { DatabaseSync } from 'node:sqlite';
import { createDecipheriv } from 'node:crypto';
import week from '../wechat/miniprogram/utils/week.js';
import { requireOK as ok } from '../public/shared/rules.mjs';
const { day, monday, dates, compare } = week;

export function wechatLogin({
  appid,
  secret,
  request = fetch,
  now = Date.now,
}) {
  return async ({ code, encryptedData, iv }, needsSteps) => {
    ok(appid && secret, '还未连接微信服务，请先看示例。', 503);
    ok(
      typeof code === 'string' && code.length > 0 && code.length < 256,
      '请重新登录微信。',
      401,
    );
    let session;
    try {
      const params = new URLSearchParams({
        appid,
        secret,
        js_code: code,
        grant_type: 'authorization_code',
      });
      const response = await request(
        'https://api.weixin.qq.com/sns/jscode2session?' + params,
        { signal: AbortSignal.timeout(8000), redirect: 'error' },
      );
      if (response.ok) session = await response.json();
    } catch {}
    ok(
      session?.openid && session.session_key && !session.errcode,
      '微信登录已过期，请重试。',
      401,
    );
    if (!needsSteps) return { openid: session.openid };
    let payload;
    try {
      const reader = createDecipheriv(
        'aes-128-cbc',
        Buffer.from(session.session_key, 'base64'),
        Buffer.from(iv, 'base64'),
      );
      payload = JSON.parse(
        Buffer.concat([
          reader.update(encryptedData, 'base64'),
          reader.final(),
        ]).toString('utf8'),
      );
    } catch {}
    const mark = payload?.watermark;
    ok(
      mark?.appid === appid &&
        Number.isSafeInteger(mark.timestamp) &&
        Math.abs(now() / 1000 - mark.timestamp) < 600 &&
        Array.isArray(payload.stepInfoList),
      '微信运动数据已失效，请重新同步。',
      400,
    );
    return { openid: session.openid, records: payload.stepInfoList };
  };
}

export function walkingWeeks({ file, hash, key, now, login }) {
  // Do not copy WeRun material into the main account store or its long-lived backups.
  const db = new DatabaseSync(file);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  const get = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const data = fn();
      db.exec('COMMIT');
      return data;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  db.exec(`
 PRAGMA busy_timeout=5000;
 PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS wx_agents(uid TEXT PRIMARY KEY,digest TEXT UNIQUE,kind TEXT,expires INTEGER);
 CREATE TABLE IF NOT EXISTS wx_weeks(uid TEXT, start INTEGER, token TEXT UNIQUE, vals TEXT, PRIMARY KEY(uid,start));
 CREATE TABLE IF NOT EXISTS wx_pairs(id TEXT PRIMARY KEY,start INTEGER, a TEXT,b TEXT, origin TEXT, va INTEGER,vb INTEGER, UNIQUE(a,b,start));
 CREATE INDEX IF NOT EXISTS wx_by_b ON wx_pairs(b,start);
 CREATE INDEX IF NOT EXISTS wx_by_origin ON wx_pairs(origin,start);
 `);
  const alias = (uid) =>
    [
      '小鹿',
      '阿夏',
      '青禾',
      '山茶',
      '小岛',
      '初雪',
      '晚风',
      '小满',
      '松果',
      '橘子',
      '清泉',
      '星野',
      '小麦',
      '微光',
      '小舟',
      '小雨',
    ][parseInt(uid[0], 16)] +
    ((parseInt(uid.slice(1, 4), 16) % 90) + 10);
  const record = (uid, start) =>
    get('SELECT * FROM wx_weeks WHERE uid=? AND start=?', uid, start);
  const values = (uid, start) =>
    JSON.parse(
      record(uid, start)?.vals || '[null,null,null,null,null,null,null]',
    );
  const duel = (a, b, start) =>
    get('SELECT * FROM wx_pairs WHERE a=? AND b=? AND start=?', a, b, start);
  function cleanup() {
    run('DELETE FROM wx_agents WHERE expires<=?', now());
    const cutoff = monday(day(now())) - 21;
    run('DELETE FROM wx_pairs WHERE start<?', cutoff);
    run('DELETE FROM wx_weeks WHERE start<?', cutoff);
  }
  function execute(uid, records, { action, token, id }) {
    const today = day(now()),
      current = monday(today),
      last = current - 7;
    cleanup();
    if (action === 'issue') {
      const grant = key();
      run(
        "INSERT OR REPLACE INTO wx_agents VALUES(?,?,'pending',?)",
        uid,
        hash(grant),
        now() + 600000,
      );
      return { grant };
    }
    if (action === 'erase' || action === 'disconnect')
      run('DELETE FROM wx_agents WHERE uid=?', uid);
    if (action === 'erase') {
      run('DELETE FROM wx_pairs WHERE a=? OR b=?', uid, uid);
      run('DELETE FROM wx_weeks WHERE uid=?', uid);
      return { erased: true };
    }
    const named =
      typeof token === 'string' &&
      /^[a-f0-9]{32}$/.test(token) &&
      get('SELECT * FROM wx_weeks WHERE token=?', token);
    const card =
      named && named.start >= last - 7 && named.start <= last ? named : null;
    if (action === 'peek' || action === 'join') {
      ok(card, '这张邀请已过期或被收回。', 410);
      const [a, b] = [card.uid, uid].sort();
      const old = duel(a, b, card.start);
      const full =
        get(
          'SELECT COUNT(*) AS n FROM wx_pairs WHERE origin=? AND start=?',
          card.uid,
          card.start,
        ).n >= 4;
      if (action === 'peek') {
        ok(!full || old || uid === card.uid, '这张邀请已经满员了。', 409);
        return {
          start: card.start,
          peer: alias(card.uid),
          self: uid === card.uid,
          existing: old?.id,
        };
      }
      ok(uid !== card.uid, '这是你自己的邀请。');
      ok(!full || old, '这张邀请已经满员了。', 409);
    }
    let focus;
    if (action === 'revoke') {
      run('UPDATE wx_weeks SET token=NULL WHERE uid=?', uid);
    }
    if (action === 'enable') {
      ok(record(uid, last), '先同步上周的步数。');
      run(
        'UPDATE wx_weeks SET token=COALESCE(token,?) WHERE uid=? AND start=?',
        key(),
        uid,
        last,
      );
    }
    if (action === 'vote' || action === 'cancel') {
      const p = get(
        'SELECT * FROM wx_pairs WHERE id=? AND (a=? OR b=?)',
        String(id),
        uid,
        uid,
      );
      ok(p && p.start === last, '这场已结束，请从最新周报再约。', 409);
      const field = p.a === uid ? 'va' : 'vb';
      ok(
        !(p.va && p.vb && action === 'cancel'),
        '已经开赛，请在我的数据中退出。',
        409,
      );
      run(
        'UPDATE wx_pairs SET ' + field + '=? WHERE id=?',
        Number(action === 'vote'),
        p.id,
      );
      const updated = duel(p.a, p.b, last);
      focus = p.id;
      if (updated.va && updated.vb) {
        run(
          'INSERT OR IGNORE INTO wx_pairs VALUES(?,?,?,?,NULL,0,0)',
          key(),
          current,
          p.a,
          p.b,
        );
        focus = duel(p.a, p.b, current).id;
      }
    }
    if (records) {
      const submitted = new Map();
      for (const r of records) {
        if (
          Number.isSafeInteger(r?.timestamp) &&
          Number.isSafeInteger(r.step) &&
          r.step >= 0
        ) {
          const d = day(r.timestamp * 1000);
          if (d < today) submitted.set(d, r.step);
        }
      }
      const sync = (start) => {
        const saved = record(uid, start);
        const before = values(uid, start);
        const vals = dates(start).map((d, i) =>
          submitted.has(d) ? submitted.get(d) : before[i],
        );
        if (vals.some((v) => v !== null))
          run(
            'INSERT INTO wx_weeks VALUES(?,?,?,?) ON CONFLICT(uid,start) DO UPDATE SET vals=excluded.vals',
            uid,
            start,
            saved ? saved.token : key(),
            JSON.stringify(vals),
          );
      };
      if (action !== 'join' || card.start === last) sync(last);
      else sync(card.start);
      if (action === 'join') {
        const [a, b] = [uid, card.uid].sort();
        const snapshot = compare(
          card.start,
          today,
          values(uid, card.start),
          values(card.uid, card.start),
        );
        ok(snapshot.valid > 0, '这七天还没有双方都有的记录。', 422);
        run(
          'INSERT OR IGNORE INTO wx_pairs VALUES(?,?,?,?,?,0,0)',
          key(),
          card.start,
          a,
          b,
          card.uid,
        );
        focus = duel(a, b, card.start).id;
      }
      if (
        get(
          'SELECT 1 FROM wx_pairs WHERE start=? AND (a=? OR b=?)',
          current,
          uid,
          uid,
        )
      )
        sync(current);
    }
    const pairs = all(
      'SELECT * FROM wx_pairs WHERE a=? OR b=? ORDER BY start DESC,rowid DESC',
      uid,
      uid,
    ).map((p) => {
      const left = uid === p.a,
        peer = left ? p.b : p.a;
      return {
        id: p.id,
        next: p.va && p.vb ? duel(p.a, p.b, p.start + 7)?.id : null,
        start: p.start,
        peer: alias(peer),
        vote: !!(left ? p.va : p.vb),
        asked: !!(left ? p.vb : p.va),
        ...compare(p.start, today, values(uid, p.start), values(peer, p.start)),
      };
    });
    const mine = record(uid, last);
    return {
      agent: get('SELECT kind FROM wx_agents WHERE uid=?', uid)?.kind || null,
      today,
      week: last,
      alias: alias(uid),
      values: mine ? JSON.parse(mine.vals) : null,
      token: mine?.token || '',
      slots:
        4 -
        get(
          'SELECT COUNT(*) AS n FROM wx_pairs WHERE origin=? AND start=?',
          uid,
          last,
        ).n,
      pairs,
      focus,
    };
  }
  // Explicit delegation: exchange the single-use grant, never give an Agent
  // WeRun, raw values, margins, invite links or any player action.
  function report(authorization, claim) {
    const raw = /^Bearer ([a-f0-9]{32})$/.exec(authorization || '')?.[1];
    ok(raw, '授权无效。', 401);
    return transaction(() => {
      const grant = get(
        'SELECT * FROM wx_agents WHERE digest=? AND expires>?',
        hash(raw),
        now(),
      );
      ok(
        grant && grant.kind === (claim ? 'pending' : 'active'),
        '授权已过期或已被收回。',
        401,
      );
      if (claim) {
        const token = key(),
          expires = (monday(day(now())) + 8) * 86400000 - 8 * 3600000;
        run(
          "UPDATE wx_agents SET digest=?,kind='active',expires=? WHERE uid=?",
          hash(token),
          expires,
          grant.uid,
        );
        return { token, expires };
      }
      const state = execute(grant.uid, null, { action: 'home' });
      return {
        expires: grant.expires,
        timezone: 'Asia/Shanghai',
        asOf: new Date(now()).toISOString(),
        matches: state.pairs
          .filter((p) => p.start >= state.week)
          .map((p) => ({
            id: p.id,
            peer: p.peer,
            period: week.span(p.start),
            live: p.start > state.week,
            me: p.a,
            opponent: p.b,
            daysCompared: p.valid,
            yesterday: p.line[state.today - p.start - 1]?.who || null,
          })),
      };
    });
  }
  return {
    cleanup,
    report,
    close: () => db.close(),
    async call(input) {
      const action = input.action;
      ok(
        [
          'peek',
          'home',
          'sync',
          'join',
          'vote',
          'cancel',
          'revoke',
          'enable',
          'erase',
          'issue',
          'disconnect',
        ].includes(action),
        '操作无效。',
        400,
      );
      const { openid, records } = await login(
        input,
        ['sync', 'join', 'vote'].includes(action),
      );
      return transaction(() => execute(hash('wx:' + openid), records, input));
    },
  };
}
