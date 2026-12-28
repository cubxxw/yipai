import { generate } from './agent.mjs';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { networkInterfaces, homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import qr from 'qrcode';
import {
  catalog,
  answer,
  validate,
  bots,
  requireOK as ok,
  line,
} from './public/shared/rules.mjs';
const root = dirname(fileURLToPath(import.meta.url)),
  pub = join(root, 'public');
const key = () => randomBytes(16).toString('hex'),
  hash = (s) => createHash('sha256').update(s).digest('hex');
const parse = JSON.parse,
  pack = JSON.stringify;
const nickname = () =>
  [
    '橘子',
    '小岛',
    '山野',
    '月亮',
    '薄荷',
    '阿栗',
    '花火',
    '电车',
    '小卷',
    '小满',
  ][Math.floor(Math.random() * 10)] + Math.floor(Math.random() * 900 + 100);
const ident = (p) => ({ id: p.id, name: p.name, avatar: p.avatar });
const sortIDs = (a, b) => [a, b].sort().join(':');
const LAN = () =>
  Object.entries(networkInterfaces())
    .filter(([k]) => /^(en|wl|eth)/.test(k))
    .flatMap(([, n]) => n)
    .find(
      (n) =>
        !n.internal &&
        n.family === 'IPv4' &&
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
    )?.address;
export function platform({
  port = 54808,
  dir = process.env.YIPAI_DATA ||
    join(homedir(), 'Library', 'Application Support', 'Yipai'),
  localOnly = false,
  composer = generate,
} = {}) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'play.sqlite'));
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;' +
      'CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, avatar INTEGER,code TEXT UNIQUE);' +
      'CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY,a TEXT,b TEXT,accepted INTEGER);' +
      'CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY,owner TEXT,base TEXT,draft TEXT,live TEXT,version INTEGER,modified INTEGER);' +
      'CREATE TABLE IF NOT EXISTS likes(player TEXT,game TEXT,PRIMARY KEY(player,game));' +
      'CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,owner TEXT,recip TEXT,capacity INTEGER,state TEXT,gameId TEXT,snapshot TEXT,params TEXT,updated INTEGER,stamp TEXT,UNIQUE(owner,stamp));' +
      'CREATE TABLE IF NOT EXISTS turns(room TEXT,player TEXT,value TEXT,played INTEGER,PRIMARY KEY(room,player));' +
      'CREATE INDEX IF NOT EXISTS turn_by_player ON turns(player);CREATE INDEX IF NOT EXISTS room_by_recipient ON rooms(recip);CREATE INDEX IF NOT EXISTS room_game ON rooms(gameId)',
  );
  const get = (q, ...args) => db.prepare(q).get(...args),
    all = (q, ...args) => db.prepare(q).all(...args),
    run = (q, ...args) => db.prepare(q).run(...args);
  const jobs = new Map();
  let lan = '',
    exposed,
    opening;
  const loop = '127.0.0.1:' + port;
  const user = (id) =>
    get('SELECT id,name,avatar,code FROM people WHERE id=?', id);
  const linked = (a, b) =>
    get('SELECT * FROM connections WHERE id=?', sortIDs(a, b));
  const dbGame = (id) => get('SELECT * FROM games WHERE id=?', id);
  function game(id) {
    const official = catalog.find((g) => g.id === id);
    if (official) return official;
    const r = dbGame(id);
    ok(r?.live, '玩法已下架或还没发布', 404);
    return {
      ...parse(r.live),
      id: r.id,
      base: r.base,
      owner: r.owner,
      version: r.version,
      official: false,
      author: user(r.owner).name,
    };
  }
  const room = (id) => get('SELECT * FROM rooms WHERE id=?', id);
  const joined = (id, u) =>
    get('SELECT * FROM turns WHERE room=? AND player=?', id, u);
  function view(r, u, full = true) {
    ok(r && r.state !== 'cancel', '这局已经撤回或不存在。', 404);
    const turns = all(
      'SELECT * FROM turns WHERE room=? ORDER BY played,rowid',
      r.id,
    );
    const mine = turns.find((x) => x.player === u);
    ok(
      mine || ((!r.recip || u === r.recip) && r.state === 'open'),
      '这局已有搭档，试试自己开一局。',
      403,
    );
    const g = parse(r.snapshot),
      meta = parse(r.params);
    const result = !!mine && r.state !== 'open';
    const players = turns.map((x) => ({
      ...ident(user(x.player)),
      ...(full && (result || x.player === u) ? { answer: parse(x.value) } : {}),
    }));
    if (result && full) players.push(...(meta.cpu || []));
    return {
      id: r.id,
      owner: r.owner,
      capacity: r.capacity,
      state: r.state,
      updated: r.updated,
      played: !!mine,
      players,
      recipient: r.recip ? ident(user(r.recip)) : null,
      game: full ? g : { title: g.title, id: g.id, kind: g.kind },
      params: full ? { q: meta.q, targets: meta.targets } : undefined,
    };
  }
  function boot(me) {
    const list = all(
      'SELECT * FROM games WHERE live IS NOT NULL ORDER BY modified DESC',
    ).map((r) => game(r.id));
    const hot = Object.fromEntries(
      all(
        "SELECT gameId,COUNT(*) AS n FROM rooms WHERE state IN ('solo','done') GROUP BY gameId",
      ).map((r) => [r.gameId, r.n]),
    );
    const likes = all('SELECT game FROM likes WHERE player=?', me.id).map(
      (x) => x.game,
    );
    const edges = all(
      'SELECT * FROM connections WHERE a=? OR b=?',
      me.id,
      me.id,
    ).map((r) => ({
      ...ident(user(me.id === r.a ? r.b : r.a)),
      status: r.accepted ? 'friend' : me.id === r.a ? 'sent' : 'pending',
    }));
    const mine = all(
      'SELECT * FROM games WHERE owner=? ORDER BY modified DESC',
      me.id,
    ).map((r) => ({
      id: r.id,
      base: r.base,
      draft: parse(r.draft),
      published: !!r.live,
      version: r.version,
      changes: r.live !== r.draft,
    }));
    const rows = all(
      "SELECT r.* FROM rooms r WHERE (recip=? OR EXISTS (SELECT 1 FROM turns WHERE room=r.id AND player=?)) AND state!='cancel' ORDER BY updated DESC,rowid DESC",
      me.id,
      me.id,
    );
    const feed = rows.map((r) => view(r, me.id, false));
    return { me, list, hot, likes, edges, mine, feed };
  }
  function handle(action, b, me) {
    const uid = me.id,
      n = Date.now(),
      id = typeof b.id === 'string' ? b.id : '';
    switch (action) {
      case 'profile': {
        ok(Number.isInteger(b.avatar) && b.avatar >= 0 && b.avatar < 7);
        run(
          'UPDATE people SET name=?,avatar=? WHERE id=?',
          line(b.name, 12),
          b.avatar,
          uid,
        );
        return { ok: true };
      }
      case 'like': {
        game(id);
        if (b.on) run('INSERT OR IGNORE INTO likes VALUES(?,?)', uid, id);
        else run('DELETE FROM likes WHERE player=? AND game=?', uid, id);
        return { ok: true };
      }
      case 'friend': {
        const p = b.code
          ? get(
              'SELECT * FROM people WHERE code=?',
              String(b.code).toUpperCase(),
            )
          : user(id);
        ok(p && p.id !== uid, '找不到这位朋友，请核对好友码。');
        const edge = linked(uid, p.id);
        if (b.remove)
          run('DELETE FROM connections WHERE id=?', sortIDs(uid, p.id));
        else if (!edge)
          run(
            'INSERT INTO connections VALUES (?,?,?,0)',
            sortIDs(uid, p.id),
            uid,
            p.id,
          );
        else if (edge.b === uid)
          run('UPDATE connections SET accepted=1 WHERE id=?', edge.id);
        return { ok: true };
      }
      case 'save': {
        const old = id ? dbGame(id) : null;
        ok(!id || old?.owner === uid, '只能编辑自己的作品', 403);
        const draft = pack(validate(b.definition));
        const base = old ? old.base : b.base ? game(String(b.base)).id : null;
        if (!old && base)
          ok(
            game(base).kind === b.definition.kind,
            '改编玩法与原作类型必须一致',
          );
        const gid = old?.id || key();
        const version = (old?.version || 0) + (b.publish ? 1 : 0);
        if (old)
          run(
            'UPDATE games SET draft=?,live=?,version=?,modified=? WHERE id=?',
            draft,
            b.publish ? draft : old.live,
            version,
            n,
            gid,
          );
        else
          run(
            'INSERT INTO games VALUES (?,?,?,?,?,?,?)',
            gid,
            uid,
            base,
            draft,
            b.publish ? draft : null,
            version,
            n,
          );
        return { id: gid, version };
      }
      case 'hide': {
        ok(dbGame(id)?.owner === uid, '只能管理自己的作品', 403);
        run('UPDATE games SET live=NULL WHERE id=?', id);
        return { ok: true };
      }
      case 'play':
      case 'invite': {
        const stamp = line(b.stamp, 64);
        const old = get(
          'SELECT * FROM rooms WHERE owner=? AND stamp=?',
          uid,
          stamp,
        );
        if (old) return view(old, uid);
        const solo = action === 'play';
        let g, meta, value;
        if (solo) {
          g = game(id);
          ok(b.version === g.version, '新版本已发布，请重新开局。');
          const q = Number(b.params?.q);
          ok(Number.isInteger(q) && q >= 0 && q <= 5, '题目已失效');
          if (g.kind === 'know' && g.config.theme !== -1)
            ok(q === g.config.theme);
          const targets = g.kind === 'seek' ? b.params.targets : [];
          ok(
            Array.isArray(targets) &&
              targets.length === (g.config.count || 0) &&
              targets.every(
                (p) =>
                  Array.isArray(p) &&
                  p.length === 2 &&
                  p.every((x) => Number.isFinite(x) && x >= 0 && x <= 1),
              ),
          );
          meta = { q, targets, cpu: bots(g) };
          value = answer(g, b.answer);
        } else {
          const original = room(id),
            turn = joined(id, uid);
          ok(
            turn && original && ['solo', 'done'].includes(original.state),
            '先完成自己的回合。',
          );
          g = parse(original.snapshot);
          const previous = parse(original.params);
          meta = { q: previous.q, targets: previous.targets };
          value = parse(turn.value);
        }
        const recipient = !solo && b.to ? String(b.to) : null;
        if (recipient) ok(linked(uid, recipient)?.accepted, '请先成为好友。');
        const capacity = solo
          ? 1
          : g.kind === 'number' && b.three && !recipient
            ? 3
            : 2;
        if (!solo && capacity === 2 && g.kind === 'number')
          meta.cpu = bots(g).slice(0, 1);
        const rid = key();
        run(
          'INSERT INTO rooms VALUES(?,?,?,?,?,?,?,?,?,?)',
          rid,
          uid,
          recipient,
          capacity,
          solo ? 'solo' : 'open',
          g.id,
          pack(g),
          pack(meta),
          n,
          stamp,
        );
        run('INSERT INTO turns VALUES(?,?,?,?)', rid, uid, pack(value), n);
        return view(room(rid), uid);
      }
      case 'join': {
        const r = room(id);
        ok(r && r.state !== 'cancel', '这局已被撤回。', 404);
        if (joined(id, uid)) return view(r, uid);
        view(r, uid);
        ok(r.state === 'open', '这局已经结束。');
        const g = parse(r.snapshot);
        const a = answer(g, b.answer);
        run('INSERT INTO turns VALUES(?,?,?,?)', id, uid, pack(a), n);
        const count = get('SELECT count(*) AS n FROM turns WHERE room=?', id).n;
        run(
          'UPDATE rooms SET updated=?,state=? WHERE id=?',
          n,
          count >= r.capacity ? 'done' : 'open',
          id,
        );
        return view(room(id), uid);
      }
      case 'cancel': {
        const r = room(id);
        ok(
          r && r.owner === uid && r.state === 'open',
          '无法撤回已完成的对局。',
        );
        run("UPDATE rooms SET state='cancel' WHERE id=?", id);
        return { ok: true };
      }
      default:
        ok(false, '未知动作', 404);
    }
  }
  function openNetwork() {
    if (lan) return Promise.resolve(lan);
    if (opening) return opening;
    const ip = LAN();
    ok(!localOnly && ip, '没找到可用的局域网，请先连接 Wi-Fi。');
    opening = new Promise((resolve, reject) => {
      exposed = createServer(router);
      exposed.once('error', () => {
        opening = null;
        reject(Error('局域网不可用'));
      });
      exposed.listen(port, ip, () => {
        lan = ip + ':' + port;
        resolve(lan);
      });
    });
    return opening;
  }
  async function router(req, res) {
    const send = (s, t, p) => {
      res.writeHead(s, {
        'content-type': t,
        'Cache-Control':
          t === 'image/webp' ? 'private,max-age=86400' : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      });
      res.end(p);
    };
    const json = (p, s = 200) =>
      send(s, 'application/json; charset=utf-8', pack(p));
    try {
      const h = req.headers.host;
      ok(h === loop || (lan && lan === h), '地址无效', 403);
      const path = req.url.split('?')[0];
      if (!path.startsWith('/api/')) {
        const fname = path === '/' ? 'index.html' : path.slice(1);
        const type = {
          '.html': 'text/html;charset=utf-8',
          '.mjs': 'text/javascript;charset=utf-8',
          '.css': 'text/css',
          '.json': 'application/json',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
        }[extname(fname)];
        const f = resolve(pub, fname);
        ok(
          req.method === 'GET' &&
            type &&
            f.startsWith(pub + '/') &&
            existsSync(f) &&
            statSync(f).isFile(),
          '页面不存在',
          404,
        );
        return send(200, type, readFileSync(f));
      }
      const sid = /(?:^|; )ypplayer=([0-9a-f]{32})(?:;|$)/.exec(
        req.headers.cookie || '',
      )?.[1];
      let me =
        sid &&
        get('SELECT id,name,avatar,code FROM people WHERE token=?', hash(sid));
      if (!me && path === '/api/boot' && req.method === 'GET') {
        const val = key();
        me = {
          id: key(),
          name: nickname(),
          avatar: 0,
          code: key().slice(0, 9).toUpperCase(),
        };
        run(
          'INSERT INTO people VALUES(?,?,?,?,?)',
          me.id,
          hash(val),
          me.name,
          me.avatar,
          me.code,
        );
        res.setHeader(
          'Set-Cookie',
          'ypplayer=' +
            val +
            '; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000',
        );
      }
      ok(me, '请刷新页面，允许保存访客身份。', 403);
      if (req.method === 'GET') {
        if (path === '/api/boot')
          return json({
            ...boot(me),
            canCompose: h === loop,
            job: jobs.get(me.id)?.status,
          });
        if (path.startsWith('/api/room/'))
          return json(view(room(path.slice(10)), me.id));
        if (path.startsWith('/api/person/')) {
          const p = get('SELECT * FROM people WHERE code=?', path.slice(12));
          ok(p, '好友码失效', 404);
          return json(ident(p));
        }
        ok(false, '不存在', 404);
      }
      ok(
        req.method === 'POST' &&
          req.headers.origin === 'http://' + h &&
          req.headers['content-type'] === 'application/json',
        '请从一拍页面进行操作。',
        403,
      );
      req.setEncoding('utf8');
      let str = '';
      for await (const chunk of req) {
        str += chunk;
        ok(str.length < 36000, '内容太长了');
      }
      const b = parse(str);
      if (
        path === '/api/compose' ||
        path === '/api/stop' ||
        path === '/api/received'
      ) {
        ok(h === loop, '只允许在主机使用创作助手。', 403);
        const prev = jobs.get(me.id);
        if (path !== '/api/compose') {
          if (path === '/api/stop') prev?.controller.abort();
          jobs.delete(me.id);
          return json({ ok: true });
        }
        if (prev?.status.state === 'working') return json(prev.status);
        const { idea, source } = b;
        const job = {
          controller: new AbortController(),
          status: { state: 'working' },
        };
        jobs.set(me.id, job);
        composer({ idea, source }, job.controller.signal)
          .then((definition) => {
            if (job.controller.signal.aborted) return;
            const old = b.id && dbGame(b.id);
            const same =
              old?.owner === me.id && parse(old.draft).kind === definition.kind;
            const base =
              b.base &&
              (dbGame(b.base)?.live || catalog.some((g) => g.id === b.base)) &&
              game(b.base).kind === definition.kind
                ? b.base
                : null;
            const out = handle(
              'save',
              { definition, base, id: same ? old.id : null },
              me,
            );
            job.status = { state: 'ready', id: out.id };
          })
          .catch((e) => {
            job.status = { state: 'error', message: e.message };
          });
        return json(job.status);
      }
      if (path === '/api/link') {
        const link = String(b.path);
        ok(/^#\/(r|f|g)\/[a-zA-Z0-9]+$/.test(link), '无效的链接');
        const data = link.split('/');
        if (data[1] === 'r') {
          const r = room(data[2]);
          ok(
            r?.owner === me.id && r.state === 'open' && !r.recip,
            '无法分享这局',
          );
        }
        if (data[1] === 'g') game(data[2]);
        if (data[1] === 'f') ok(me.code === data[2]);
        const target = b.wifi ? await openNetwork() : h;
        const url = 'http://' + target + '/' + link;
        return json({
          url,
          qr: await qr.toDataURL(url, { margin: 2, width: 320 }),
        });
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = handle(path.slice(5), b, me);
        db.exec('COMMIT');
        json(out);
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    } catch (e) {
      if (!e.status) console.error(e.message);
      json(
        { error: e.status ? e.message : '操作失败，请稍后再试。' },
        e.status || 400,
      );
    }
  }
  const srv = createServer(router);
  return {
    start: () =>
      new Promise((done, fail) => {
        srv.once('error', fail);
        srv.listen(port, '127.0.0.1', () => done('http://' + loop));
      }),
    close: () => {
      for (const j of jobs.values()) j.controller.abort();
      srv.close();
      exposed?.close();
      db.close();
    },
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(
    await platform({ port: Number(process.env.PORT) || 54808 }).start(),
  );
