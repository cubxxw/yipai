import { tables } from './lib/table.mjs';
import { paEndpoint } from './lib/pa.mjs';
import { tableEndpoint, fragment } from './lib/table-mcp.mjs';
import { parties } from './lib/parties.mjs';
import { walkingWeeks, wechatLogin } from './lib/wechat.mjs';
import { roomEvents } from './lib/room-events.mjs';
import { cloudPolicy, recoveryCodes } from './lib/cloud.mjs';
import { playerSessions } from './lib/player-sessions.mjs';
import { leagues } from './lib/leagues.mjs';
import { agentSports } from './lib/agent-sports.mjs';
import { introductions } from './lib/introductions.mjs';
import { matchService } from './lib/matches.mjs';
import { dayKey, metrics } from './public/shared/registry.mjs';
import { agentService, agentCard } from './lib/agents.mjs';
import { prepareQuestion } from './agent.mjs';
import { generate } from './agent.mjs';
import { createServer } from 'node:http';
import {
  accessSync,
  constants,
  readFileSync,
  mkdirSync,
  existsSync,
  statSync,
} from 'node:fs';
import { delimiter, dirname, join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { networkInterfaces, homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import qr from 'qrcode';
import {
  catalog,
  validate,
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
  publicOrigin = '',
  composer = generate,
  questioner = prepareQuestion,
  now = Date.now,
  miniLogin,
} = {}) {
  const writerAvailable =
    composer !== generate ||
    (process.env.PATH || '').split(delimiter).some((dir) => {
      if (!dir) return false;
      try {
        const exe = join(dir, 'codex');
        accessSync(exe, constants.X_OK);
        return statSync(exe).isFile();
      } catch {
        return false;
      }
    });
  const cloud = publicOrigin ? cloudPolicy(publicOrigin) : null;
  const dist = join(root, 'dist');
  const built = cloud && existsSync(join(dist, 'index.html'));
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
  const wxWeeks = walkingWeeks({
    file: join(dir, 'wechat.sqlite'),
    key,
    hash,
    now,
    login:
      miniLogin ||
      wechatLogin({
        appid: process.env.YIPAI_WX_APPID,
        secret: process.env.YIPAI_WX_SECRET,
        now,
      }),
  });
  const recovery = recoveryCodes({ db, run, get, key, hash });
  const sessions = playerSessions({
    db,
    get,
    all,
    run,
    key,
    hash,
    now,
    recovery,
    transaction,
  });
  const setPlayer = (res, value) =>
    res.setHeader(
      'Set-Cookie',
      (cloud ? '__Host-ypplayer=' : 'ypplayer=') +
        value +
        '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' +
        (value ? 31536000 : 0) +
        (cloud ? '; Secure' : ''),
    );
  const jobs = new Map(),
    predictions = new Map();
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
  const matches = matchService({
    get,
    all,
    run,
    game,
    user,
    ident,
    linked,
    key,
  });
  const { view, room } = matches;
  const arena = leagues({ db, get, run, all, user, ident, key, linked, now });
  const reports = () =>
    transaction(() => {
      arena.reporter.tick();
      arena.weekly.settle();
    });
  const agents = agentService({
    playAgent: (agent, action, b) =>
      action === 'discover'
        ? hall.play.discover(agent, b)
        : hall.play.propose(agent, b),
    duoAgent: (...args) => hall.duoAgent(...args),
    disconnectSports: arena.disconnect,
    sports: agentSports(arena, (uid) => ({
      parties: hall.list(uid),
      quick: all(
        "SELECT r.* FROM rooms r WHERE (recip=? OR EXISTS(SELECT 1 FROM turns WHERE room=r.id AND player=?)) AND r.state IN ('open','done') ORDER BY updated DESC",
        uid,
        uid,
      ).map((r) => view(r, uid, false)),
      games: all('SELECT id,live FROM games WHERE live IS NOT NULL').map(
        (x) => ({ id: x.id, title: parse(x.live).title }),
      ),
      works: all('SELECT id,draft,version FROM games WHERE owner=?', uid).map(
        (x) => ({ id: x.id, title: parse(x.draft).title, version: x.version }),
      ),
      invites: arena.home(uid).invited,
    })),
    db,
    get,
    run,
    all,
    key,
    hash,
    matches,
    save: (uid, definition) => handle('save', { definition }, { id: uid }),
  });
  const roomSignals = roomEvents(
    (id) =>
      !!get(
        'SELECT 1 FROM player_sessions WHERE id=? AND expires>?',
        id,
        Number(now()),
      ),
  );
  const hall = parties({
    notifyInvite: roomSignals.notify,
    db,
    get,
    run,
    all,
    user,
    ident,
    linked,
    key,
    now,
    game,
    arena,
    agents,
    handle,
  });
  const cards = tables({
    db,
    run,
    get,
    hash,
    key,
    hall,
    user,
    linked,
    handle,
    newGuest: () => guest(false, null, true).me,
  });
  function guest(mini, ua, cardOnly = false) {
    const value = mini ? key() : null,
      me = {
        id: key(),
        name: nickname(),
        avatar: 0,
        code: key().slice(0, 9).toUpperCase(),
      };
    run(
      'INSERT INTO people VALUES(?,?,?,?,?)',
      me.id,
      mini ? hash('mini/' + value) : null,
      me.name,
      me.avatar,
      me.code,
    );
    // Existing players predate explicit sign-up. Only mark fresh web guests.
    if (!mini && !cardOnly) run('INSERT INTO web_guests(uid) VALUES(?)', me.id);
    return {
      value: cardOnly ? null : mini ? value : sessions.open(me.id, ua),
      me,
    };
  }
  // The private client credential never travels through a browser or a model.
  // Only a human with the short-lived code can bind the requesting device.
  db.exec(
    'CREATE TABLE IF NOT EXISTS pair_requests(code TEXT PRIMARY KEY, digest TEXT UNIQUE, expires INTEGER)',
  );
  function propose() {
    run('DELETE FROM pair_requests WHERE expires<=?', Number(now()));
    const token = key() + key(),
      code = key().slice(0, 10).toUpperCase();
    run(
      'INSERT INTO pair_requests VALUES(?,?,?)',
      hash(code),
      hash(token),
      Number(now()) + 600000,
    );
    return { token, code };
  }
  const intros = introductions({ db, get, run, matches, user, ident });
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  async function body(req, clip = false) {
    req.setEncoding('utf8');
    let str = '';
    for await (const chunk of req) {
      str += chunk;
      ok(str.length < (clip ? 11186000 : 36000), '内容太长了');
    }
    let data;
    try {
      data = parse(str);
    } catch {
      // JSON.parse may include private request fragments in its error message.
      ok(false, '请提交有效的 JSON 对象。');
    }
    ok(data && typeof data === 'object' && !Array.isArray(data));
    return data;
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
    const { peers } = hall.tallies(me.id);
    for (const e of edges) if (e.status === 'friend') e.duel = peers.get(e.id);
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
      modified: r.modified,
    }));
    const rows = all(
      "SELECT r.* FROM rooms r WHERE (recip=? OR EXISTS (SELECT 1 FROM turns WHERE room=r.id AND player=?)) AND state!='cancel' ORDER BY updated DESC,rowid DESC",
      me.id,
      me.id,
    );
    const feed = rows.map((r) => view(r, me.id, false));
    return {
      me,
      list,
      roomTotal: hall.summary(me.id).total,
      hot,
      likes,
      edges,
      mine,
      feed,
      day: dayKey(),
      arena: arena.home(me.id),
      intro: intros.status(me.id),
      card: agents.current(me.id),
      agent: agents.link(me.id) || null,
    };
  }
  function handle(action, b, me) {
    const uid = me.id,
      n = Date.now(),
      id = typeof b.id === 'string' ? b.id : '';
    if (action.startsWith('race/')) {
      if (action === 'race/renew') arena.weekly.settle();
      if (b.connectCode && ['race/create', 'race/join'].includes(action)) {
        // Pair and grant in the same transaction. An invalid invite must not consume the code.
        const used =
          action === 'race/create'
            ? get(
                'SELECT id FROM contests WHERE owner=? AND stamp=?',
                uid,
                b.stamp,
              )
            : get(
                'SELECT id FROM seats WHERE contest=? AND uid=? AND ended IS NULL',
                id,
                uid,
              );
        if (!used) {
          handle('confirm-device', { code: b.connectCode }, me);
          b.tracking = agents.link(uid).id;
        }
      }
      if (cloud && ['race/create', 'race/join'].includes(action) && b.nickname)
        run('UPDATE people SET name=? WHERE id=?', line(b.nickname, 12), uid);
      return arena.command(uid, action.slice(5), b);
    }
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
        if (
          intros.status(uid)?.peer?.id === p.id &&
          (b.remove || linked(uid, p.id)?.accepted)
        )
          intros.leave(uid);
        return { ok: true };
      }
      case 'save': {
        const old = id ? dbGame(id) : null;
        if (id && !old && Number.isSafeInteger(b.expectedModified))
          ok(false, '原草稿已删除', 409);
        ok(!id || old?.owner === uid, '只能编辑自己的作品', 403);
        ok(
          !old ||
            b.expectedModified === undefined ||
            b.expectedModified === old.modified,
          '这份作品已有修改，请保留副本或重新打开',
          409,
        );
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
            Math.max(n, old.modified + 1),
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
      case 'delete-draft': {
        const old = dbGame(id);
        ok(old?.owner === uid, '只能删除自己的草稿', 403);
        ok(
          !old.live &&
            old.modified === b.modified &&
            pack(b.draft) === old.draft,
          '作品已变更，请刷新后确认',
          409,
        );
        run('DELETE FROM likes WHERE game=?', id);
        run(
          'DELETE FROM games WHERE id=? AND owner=? AND live IS NULL',
          id,
          uid,
        );
        return { ok: true };
      }
      case 'hide': {
        const current = dbGame(id);
        ok(current?.owner === uid, '只能管理自己的作品', 403);
        ok(
          b.expectedModified === undefined ||
            b.expectedModified === current.modified,
          '作品已变更，请重新核对后下架',
          409,
        );
        run(
          'UPDATE games SET live=NULL,modified=? WHERE id=?',
          Math.max(n, current.modified + 1),
          id,
        );
        return { ok: true };
      }
      case 'seek':
        return intros.seek(uid, id);
      case 'leave':
        intros.leave(uid);
        return { ok: true };
      case 'confirm-device': {
        const code = line(b.code, 20).toUpperCase().replace(/[- ]/g, '');
        const pending = get(
          'SELECT digest FROM pair_requests WHERE code=? AND expires>?',
          hash(code),
          Number(now()),
        );
        ok(pending, '连接码无效或已过期，请让自己的 Agent 重新申请');
        ok(!agents.link(uid), '已经连接了 Agent，更换前请先断开', 409);
        const agent = key();
        run(
          'INSERT INTO agents VALUES(?,?,?,?)',
          agent,
          uid,
          line(b.name || '我的助手', 12),
          pending.digest,
        );
        run('DELETE FROM pair_requests WHERE code=?', hash(code));
        if (b.contest) {
          const c = arena.find(b.contest);
          ok(c && !c.closed, '比赛已经结束');
          arena.command(uid, 'track', { id: b.contest, on: true });
        }
        return { ok: true };
      }
      case 'pair':
        return agents.register(uid, b.name);
      case 'unpair':
        agents.disconnect(uid);
        return { ok: true };
      case 'delegate':
        return agents.assign(uid, b);
      case 'pick':
        return agents.play(uid, b, n);
      case 'play':
      case 'invite':
      case 'join':
      case 'cancel':
        return matches.act(action, b, uid, n);
      default:
        ok(false, '未知动作', 404);
    }
  }
  function openNetwork() {
    if (lan) return Promise.resolve(lan);
    if (opening) return opening;
    const ip = LAN();
    ok(!cloud && !localOnly && ip, '没找到可用的局域网，请先连接 Wi-Fi。');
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
  const pa = paEndpoint({ agents, transaction });
  async function router(req, res) {
    const send = (s, t, p, immutable = false) => {
      res.writeHead(s, {
        'content-type': t,
        'Cache-Control': immutable
          ? 'public,max-age=31536000,immutable'
          : t === 'image/webp'
            ? 'public,max-age=86400'
            : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
      });
      res.end(p);
    };
    const json = (p, s = 200) =>
      send(s, 'application/json; charset=utf-8', pack(p));
    try {
      const h = req.headers.host;
      const path = req.url.split('?')[0];
      if (cloud) {
        if (!cloud.gate(req, res, path)) return;
      } else ok(h === loop || (lan && lan === h), '地址无效', 403);
      const localHost =
        !cloud && h === loop && req.socket.localAddress === '127.0.0.1';
      if (path === '/healthz' && ['GET', 'HEAD'].includes(req.method))
        return json({
          ok: get('SELECT 1 AS ready').ready === 1,
          version: '0.10.0',
        });
      if (
        path === '/api/wechat/agent/claim' ||
        path === '/api/wechat/agent/report'
      ) {
        ok(
          (cloud || localHost) && req.method === 'POST',
          '请使用小程序战报接口。',
          403,
        );
        return json(
          wxWeeks.report(req.headers.authorization, path.endsWith('/claim')),
        );
      }
      if (path === '/api/wechat/week') {
        ok(
          (cloud || localHost) &&
            req.method === 'POST' &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
          '小程序请求无效。',
          403,
        );
        return json(await wxWeeks.call(await body(req)));
      }
      if (path === '/muse-card.txt' && ['GET', 'HEAD'].includes(req.method)) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        return send(
          200,
          'text/plain; charset=utf-8',
          fragment(cloud?.origin || 'http://' + h),
        );
      }
      if (!path.startsWith('/api/')) {
        if (path === '/muse-play.md' && ['GET', 'HEAD'].includes(req.method))
          return send(
            200,
            'text/markdown; charset=utf-8',
            readFileSync(join(pub, 'muse-play.md')),
          );
        if (path === '/yipai-mcp.tgz' && ['GET', 'HEAD'].includes(req.method)) {
          const file = join(dist, 'yipai-mcp.tgz');
          ok(existsSync(file), '此站点暂未提供客户端', 404);
          res.setHeader(
            'Content-Disposition',
            'attachment; filename="yipai-mcp.tgz"',
          );
          return send(200, 'application/gzip', readFileSync(file));
        }
        if (path === '/SKILL.md' && ['GET', 'HEAD'].includes(req.method)) {
          return send(
            200,
            'text/markdown; charset=utf-8',
            readFileSync(join(root, 'skills', 'yipai', 'SKILL.md')),
          );
        }
        const fname =
          path === '/muse'
            ? 'muse.html'
            : path === '/'
              ? 'index.html'
              : path.slice(1);
        const type = {
          '.html': 'text/html;charset=utf-8',
          '.mjs': 'text/javascript;charset=utf-8',
          '.css': 'text/css',
          '.json': 'application/json',
          '.webp': 'image/webp',
          '.svg': 'image/svg+xml',
        }[extname(fname)];
        const hallAsset =
          fname === 'mini.html' ||
          fname === 'week.html' ||
          /^(hall|mini)-[a-f0-9]{16}\.mjs$/.test(fname);
        const bundle = built && /^app-[a-f0-9]{16}\.mjs$/.test(fname);
        const baseDir = hallAsset
          ? join(dist, 'wechat/web')
          : bundle || (built && fname === 'index.html')
            ? dist
            : pub;
        const f = resolve(baseDir, fname);
        ok(
          ['GET', 'HEAD'].includes(req.method) &&
            type &&
            f.startsWith(baseDir + '/') &&
            existsSync(f) &&
            statSync(f).isFile(),
          '页面不存在',
          404,
        );
        if (fname === 'index.html') {
          const html = readFileSync(f, 'utf8').replace(
            '</head>',
            (existsSync(join(dist, 'wechat/web/mini.html'))
              ? '<meta name="yipai-hall" content="' +
                (cloud ? 'yes' : 'local') +
                '">'
              : '') +
              (cloud
                ? '<meta property="og:image" content="' +
                  cloud.origin +
                  '/art/race.webp">'
                : '') +
              '</head>',
          );
          return send(200, type, html);
        }
        return send(200, type, readFileSync(f), bundle);
      }
      if (path === '/api/table') {
        // Uncredentialed CORS is isolated to a room-only capability. Never
        // accept a browser session, an Agent credential or a mini-app ticket.
        ok(
          (cloud || localHost) && !req.headers.cookie,
          '请在独立卡片中打开。',
          403,
        );
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Authorization, Content-Type',
        );
        res.setHeader('Access-Control-Allow-Methods', 'POST');
        res.setHeader('Access-Control-Max-Age', '600');
        if (req.method === 'OPTIONS') return send(204, 'text/plain', '');
        const seat = /^Table ([0-9a-f]{64})$/.exec(
          req.headers.authorization || '',
        )?.[1];
        ok(
          seat &&
            req.method === 'POST' &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
          '卡片身份无效。',
          403,
        );
        const data = await body(req);
        return json(transaction(() => cards.invoke(seat, data)));
      }
      if (path.startsWith('/api/pa/')) {
        ok(cloud || localHost, '请使用 HTTPS 站点或本机地址。', 403);
        return json(await pa(req, path, cloud?.origin || 'http://' + h, body));
      }
      if (path === '/api/mcp') {
        ok(
          (cloud || localHost) && !req.headers.origin,
          '请在 MCP 客户端连接。',
          403,
        );
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return json({ error: 'Use POST' }, 405);
        }
        ok(
          req.headers['content-type']?.split(';')[0] === 'application/json',
          '请输入 JSON。',
          415,
        );
        const seat = /^Table ([0-9a-f]{64})$/.exec(
          req.headers.authorization || '',
        )?.[1];
        const bearer = /^Bearer ([a-f0-9]{64})$/.exec(
          req.headers.authorization || '',
        )?.[1];
        if (bearer) agents.authenticate(bearer);
        ok(
          !req.headers.authorization || seat || bearer,
          '请使用已配对身份或独立牌桌身份。',
          401,
        );
        return await tableEndpoint(
          req,
          res,
          await body(req),
          cloud?.origin || 'http://' + h,
          cards.preview,
          seat ? (data) => transaction(() => cards.invoke(seat, data)) : null,
          bearer
            ? (action, b) => transaction(() => agents.invoke(bearer, action, b))
            : null,
        );
      }
      if (path.startsWith('/api/agent/v1/')) {
        ok(
          (cloud || localHost) &&
            req.method === 'POST' &&
            !req.headers.origin &&
            req.headers['content-type'] === 'application/json',
          cloud ? '请通过个人 Agent 客户端访问' : '仅支持本机 Agent',
          403,
        );
        if (path === '/api/agent/v1/connect') {
          await body(req);
          return json(transaction(propose));
        }
        const token = /^Bearer ([a-f0-9]{64})$/.exec(
          req.headers.authorization || '',
        )?.[1];
        ok(token, '请先连接', 403);
        const input = await body(req);
        return json(
          transaction(() =>
            agents.invoke(token, path.slice('/api/agent/v1/'.length), input),
          ),
        );
      }
      // Native guests use an isolated credential. No cookie or browser origin
      // can issue a native command and the credential is invalid on web routes.
      if (
        path === '/api/mini/guest' ||
        path === '/api/mini/hall' ||
        path === '/api/mini/hall/clip'
      ) {
        ok(
          (cloud || localHost) &&
            !req.headers.origin &&
            !req.headers.cookie &&
            req.method === 'POST' &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
          '请从小程序打开',
          403,
        );
        if (path.endsWith('/guest')) {
          await body(req);
          return json({ ticket: guest(true).value });
        }
        const ticket = /^Bearer ([a-f0-9]{32})$/.exec(
          req.headers.authorization || '',
        )?.[1];
        const guestUser =
          ticket &&
          get(
            'SELECT id,name,avatar,code FROM people WHERE token=?',
            hash('mini/' + ticket),
          );
        ok(guestUser, '当前设备身份已失效', 401);
        const clip = path.endsWith('/clip');
        const b = await body(req, clip);
        if (clip) return json(hall.video(guestUser.id, b));
        return json(transaction(() => hall.invoke(guestUser, b)));
      }
      const pattern = cloud
        ? /(?:^|; *)__Host-ypplayer=([0-9a-f]{32})(?:;|$)/
        : /(?:^|; *)ypplayer=([0-9a-f]{32})(?:;|$)/;
      const sid = pattern.exec(req.headers.cookie || '')?.[1];
      const ua = req.headers['user-agent'];
      const session = sessions.current(sid, ua);
      let me = session && user(session.uid);
      const expected = req.headers['x-yipai-player'];
      if (expected && expected !== me?.id) {
        res.setHeader('X-Yipai-Session', 'changed');
        ok(false, '登录身份已变化，请刷新。', 409);
      }
      if (
        !me &&
        ['/api/boot', '/api/hall'].includes(path) &&
        req.method === 'GET'
      ) {
        const first = transaction(() => guest(false, ua));
        me = first.me;
        setPlayer(res, first.value);
      }
      if (req.method === 'GET' && path === '/api/hall/events') {
        if (!me || !session || req.headers.accept !== 'text/event-stream') {
          res.writeHead(204);
          res.end();
          return;
        }
        return roomSignals.listen(res, session);
      }
      ok(me, '请刷新页面，允许保存访客身份。', 403);
      if (req.method === 'GET') {
        if (path === '/api/hall')
          return json({
            ...hall.invoke(me, { op: 'home' }),
            guest: sessions.isGuest(me.id),
            needsBackup: sessions.needsBackup(me.id),
            accountEnabled: !!cloud || localHost,
            sessionExpired: !!sid && !session,
          });
        if (path === '/api/boot') {
          const [page, target] = String(
            req.headers['x-yipai-page'] || '',
          ).split('/');
          let initial;
          if (page === 'entry') initial = arena.preview(me.id, target);
          if (page === 'race') initial = arena.detail(target, me.id);
          return json({
            ...boot(me),
            initial,
            canCompose: localHost && writerAvailable,
            localWriter: localHost,
            canPair: !!cloud || localHost,
            cloud: !!cloud,
            job: jobs.get(me.id)?.status,
          });
        }
        if (path.startsWith('/api/race/'))
          return json(arena.detail(path.slice(10), me.id));
        if (path.startsWith('/api/entry/'))
          return json(arena.preview(me.id, path.slice(11)));
        if (path.startsWith('/api/room/'))
          return json(view(room(path.slice(10)), me.id));
        if (path.startsWith('/api/value/')) {
          const metric = path.slice('/api/value/'.length);
          ok(Object.hasOwn(metrics, metric), '未知指标');
          const day = dayKey();
          return json({ day, previous: matches.lastValue(me.id, day, metric) });
        }
        if (path.startsWith('/api/person/')) {
          const p = get('SELECT * FROM people WHERE code=?', path.slice(12));
          ok(p, '好友码失效', 404);
          return json(ident(p));
        }
        ok(false, '不存在', 404);
      }
      ok(
        req.method === 'POST' &&
          req.headers.origin === (cloud ? cloud.origin : 'http://' + h) &&
          req.headers['content-type'] === 'application/json',
        '请从一拍页面进行操作。',
        403,
      );
      const b = await body(req, path === '/api/hall/clip');
      // Reading the request can yield to a logout or a login in another tab.
      ok(
        sessions.current(sid, ua)?.id === session.id,
        '登录已失效，请刷新。',
        401,
      );
      if (path === '/api/hall/clip') return json(hall.video(me.id, b));
      if (path === '/api/account') {
        ok(cloud || localHost, '请在一拍官网或本机管理登录。', 403);
        if (!['status', 'devices', 'cancel'].includes(b.op))
          cloud?.limitLogin(req);
        const { cookie, ...result } = transaction(() =>
          sessions.invoke(session, b, ua),
        );
        if (cookie !== undefined) setPlayer(res, cookie);
        if (
          [
            'rename-device',
            'revoke',
            'saved-backup',
            'backup',
            'withdraw',
          ].includes(b.op)
        )
          roomSignals.notify(me.id);
        if (cookie && ['login', 'recover'].includes(b.op))
          roomSignals.notify(sessions.current(cookie, ua).uid);
        return json(result);
      }
      if (path === '/api/hall') {
        const result = transaction(() => hall.invoke(me, b));
        if (b.op === 'profile') roomSignals.notify(me.id);
        result.guest = sessions.isGuest(me.id);
        if (b.op !== 'inbox') result.needsBackup = sessions.needsBackup(me.id);
        if (b.op === 'friend-card') {
          const origin = cloud ? cloud.origin : 'http://' + h;
          result.friendQR = await qr.toDataURL(
            origin + '/mini.html#friend=' + result.friendCard,
            { margin: 4, width: 320 },
          );
        }
        return json(result);
      }
      if (b.connectCode) ok(cloud || localHost, '请在主机上配对', 403);
      if (cloud && path === '/api/recovery')
        return json(
          transaction(() =>
            sessions.invoke(session, { op: 'backup', player: me.id }, ua),
          ),
        );
      if (cloud && path === '/api/recover') {
        const value = transaction(() => sessions.recover(b.code, session, ua));
        setPlayer(res, value);
        roomSignals.notify(sessions.current(value, ua).uid);
        return json({ ok: true });
      }
      if (
        [
          '/api/pair',
          '/api/confirm-device',
          '/api/unpair',
          '/api/prepare',
        ].includes(path)
      )
        ok(
          localHost || (cloud && path !== '/api/prepare'),
          '请从主机管理 Agent',
          403,
        );
      if (
        path === '/api/compose' ||
        path === '/api/stop' ||
        path === '/api/received'
      ) {
        ok(localHost, '只允许在主机使用创作助手。', 403);
        const prev = jobs.get(me.id);
        if (path !== '/api/compose') {
          if (
            (b.ticket && b.ticket !== prev?.status.ticket) ||
            (path === '/api/received' && prev?.status.state === 'working')
          )
            return json({ ok: true });
          if (path === '/api/stop') prev?.controller.abort();
          jobs.delete(me.id);
          return json({ ok: true });
        }
        if (prev?.status.state === 'working') return json(prev.status);
        const { idea, source } = b;
        const editing = b.id && dbGame(b.id);
        // A late composition must not overwrite a newer edit on another device.
        const expected = b.expectedModified ?? editing?.modified;
        const job = {
          controller: new AbortController(),
          status: { state: 'working', ticket: key() },
        };
        jobs.set(me.id, job);
        composer({ idea, source }, job.controller.signal)
          .then((definition) => {
            if (job.controller.signal.aborted) return;
            const old = b.id && dbGame(b.id);
            const same =
              old?.owner === me.id &&
              old.modified === expected &&
              parse(old.draft).kind === definition.kind;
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
            job.status = { ...job.status, state: 'ready', id: out.id };
          })
          .catch((e) => {
            job.status = { ...job.status, state: 'error', message: e.message };
          });
        return json(job.status);
      }
      if (path === '/api/prepare') {
        let job = predictions.get(me.id);
        if (!job) {
          const controller = new AbortController();
          const promise = Promise.resolve()
            .then(() => questioner(controller.signal))
            .then((raw) => {
              ok(!controller.signal.aborted);
              const card = agentCard(raw);
              agents.put(me.id, 'codex', 'Codex', card);
            })
            .finally(() => predictions.delete(me.id));
          job = { controller, promise };
          predictions.set(me.id, job);
        }
        try {
          await job.promise;
        } catch {
          return json(
            { error: '出题未完成，请检查本机 Codex 登录或稍后重试。' },
            503,
          );
        }
        return json({ ready: true });
      }
      if (cloud && path === '/api/race/share') {
        const race = transaction(() => {
          const id =
            b.id || handle('race/create', { ...b.create, friends: [] }, me).id;
          arena.command(me.id, 'link', { id });
          return arena.detail(id, me.id);
        });
        const url = cloud.origin + '/#/entry/' + race.access;
        return json({
          url,
          race,
          qr: await qr.toDataURL(url, { margin: 3, width: 360 }),
        });
      }
      if (path === '/api/link') {
        const link = String(b.path);
        ok(/^#\/(r|f|g|entry)\/[a-zA-Z0-9]+$/.test(link), '无效的链接');
        const data = link.split('/');
        if (data[1] === 'r') {
          const r = room(data[2]);
          ok(
            r?.owner === me.id && r.state === 'open' && !r.recip,
            '无法分享这局',
          );
        }
        if (data[1] === 'entry')
          ok(
            arena.preview(me.id, data[2]).owner.id === me.id,
            '请由发起人分享',
            403,
          );
        if (data[1] === 'g') game(data[2]);
        if (data[1] === 'f') ok(me.code === data[2]);
        const origin = cloud
          ? cloud.origin
          : 'http://' + (b.wifi ? await openNetwork() : h);
        const url = origin + '/' + link;
        return json({
          url,
          qr: await qr.toDataURL(url, { margin: 2, width: 320 }),
        });
      }
      return json(transaction(() => handle(path.slice(5), b, me)));
    } catch (e) {
      if (!e.status) console.error(e.message);
      json(
        { error: e.status ? e.message : '操作失败，请稍后再试。' },
        e.status || 400,
      );
    }
  }
  const srv = createServer(router);
  let timer, expiry;
  function beginReports() {
    const cleanup = () => {
      wxWeeks.cleanup();
      sessions.cleanup();
    };
    cleanup();
    expiry = setInterval(cleanup, 3600000);
    expiry.unref();
    reports();
    timer = setInterval(() => {
      try {
        reports();
      } catch (e) {
        console.error('report tick failed', e.message);
      }
    }, 15000);
    timer.unref();
  }
  return {
    tick: reports,
    start: () =>
      new Promise((done, fail) => {
        srv.once('error', fail);
        srv.listen(port, '127.0.0.1', () => {
          beginReports();
          done('http://' + loop);
        });
      }),
    close: () => {
      clearInterval(timer);
      clearInterval(expiry);
      for (const j of [...jobs.values(), ...predictions.values()])
        j.controller.abort();
      roomSignals.close();
      srv.close();
      exposed?.close();
      hall.close();
      wxWeeks.close();
      db.close();
    },
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(
    await platform({
      port: Number(process.env.PORT) || 54808,
      publicOrigin: process.env.YIPAI_ORIGIN || '',
    }).start(),
  );
