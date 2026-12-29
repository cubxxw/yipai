import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';
import { chase, sports, outcome } from '../public/shared/competition.mjs';

const host = 'play.example.org',
  publicOrigin = 'https://' + host;
const port = 54831;
function client() {
  let cookie = '';
  return async function send(path, data, status = 200, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: '/api/' + path,
          agent: false,
          method: data ? 'POST' : 'GET',
          headers: {
            host,
            'x-forwarded-proto': 'https',
            cookie,
            'content-type': 'application/json',
            ...(!path.startsWith('agent/') && data
              ? { origin: publicOrigin }
              : {}),
            ...headers,
          },
        },
        (res) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (raw += chunk));
          res.on('end', () => {
            try {
              assert.equal(res.statusCode, status, path);
              const set = res.headers['set-cookie']?.[0];
              if (set) {
                for (const flag of [
                  '__Host-ypplayer=',
                  'HttpOnly',
                  'SameSite=Lax',
                  'Secure',
                  'Path=/',
                ])
                  assert.ok(set.includes(flag));
                cookie = set.split(';')[0];
              }
              resolve(JSON.parse(raw));
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify(data));
    });
  };
}

test('Cloud invite is reusable, opt-in, revocable and persists through a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-cloud-'));
  const launch = () => platform({ port, dir, publicOrigin });
  let server = launch();
  try {
    await server.start();
    const a = client(),
      b = client(),
      c = client();
    const { me, canPair, canCompose, cloud } = await a('boot');
    assert.ok(cloud && canPair && !canCompose);
    await b('boot');
    await c('boot');
    await a('prepare', {}, 403);
    await a('compose', {}, 403);
    await a('profile', { name: '小北', avatar: 2 });
    const create = { kind: 'walk', stamp: 'first' };
    const invite = await a('race/share', { create });
    const { id, access } = invite.race;
    assert.equal(invite.url, publicOrigin + '/#/entry/' + access);
    assert.ok(invite.qr.startsWith('data:image/png'));
    assert.equal((await a('race/share', { create })).url, invite.url);
    assert.equal((await b('entry/' + access)).count, 1);
    assert.equal((await a('race/' + id)).count, 1);
    const entry = await b('boot', undefined, 200, {
      'X-Yipai-Page': 'entry/' + access,
    });
    assert.equal(entry.initial.owner.name, '小北');
    await b('race/join', { id, access, nickname: '阿夏' });
    assert.equal((await b('boot')).me.name, '阿夏');
    await b('race/share', { id }, 403);
    const day = invite.race.today.day;
    await b('race/record', { id, day, value: 35, revision: 0 });
    await a('race/record', { id, day, value: 40, revision: 0 });
    await a('race/link', { id, off: true });
    await c('race/join', { id, access }, 403);
    const { token } = await a('pair', { name: '赛事助手' });
    const agent = () =>
      a('agent/v1/arena', {}, 200, { authorization: 'Bearer ' + token });
    assert.equal((await agent()).competitions.length, 0);
    await a('race/track', { id, on: true });
    assert.equal((await agent()).competitions[0].today.board[0].id, me.id);
    await a('unpair', {});
    await a('agent/v1/arena', {}, 403, { authorization: 'Bearer ' + token });
    const { code, receipt } = await a('recovery', {});
    assert.ok((await a('hall')).needsBackup);
    await a('account', { op: 'saved-backup', player: me.id, receipt });
    assert.equal((await a('hall')).needsBackup, false);
    server.close();
    server = launch();
    await server.start();
    await c('recover', { code });
    assert.equal((await c('boot')).me.id, me.id);
    assert.equal((await c('race/' + id)).today.board[0].value, 40);
    await a('race/' + id, undefined, 403);
    await b('recover', { code }, 403);
    assert.equal((await b('race/' + id)).count, 2);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('A comeback needs exactly one unit more than the current leader', () => {
  const when = (kind, first, mine) => {
    const spec = { kind, ...sports[kind] },
      result = outcome(spec, '2026-01-01', '2026-01-01', [
        { id: 'runner', value: mine },
        { id: 'leader', name: '小北', value: first },
      ]);
    return chase(spec, result, 'runner');
  };
  assert.equal(when('walk', 42, 28), '再走 15 分钟，就能反超小北');
  assert.equal(when('run', 5.25, 4.65), '再跑 0.61 公里，就能反超小北');
  assert.equal(when('walk', 10, null), '');
  assert.equal(when('walk', 10, 10), '');
});

test('device login keeps two sessions in sync, preserves opponents, and recovery ends all old sessions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-devices-'));
  let time = Date.now();
  const launch = () => platform({ port, dir, publicOrigin, now: () => time });
  let server = launch();
  try {
    await server.start();
    const a = client(),
      b = client(),
      c = client(),
      d = client();
    const host = (await a('hall')).me,
      guest = (await b('hall')).me,
      fresh = (await c('hall')).me,
      other = (await d('hall')).me;
    const account =
      (send, player) =>
      (op, data = {}, status = 200) =>
        send('account', { player, op, ...data }, status);
    const owner = account(a, host.id),
      before = account(c, fresh.id),
      rival = account(b, guest.id),
      next = account(d, other.id);
    const {
      room: { id, code },
    } = await a('hall', { op: 'create', stamp: 'round', game: 'number' });
    const invitation = await b('hall', { op: 'preview', code });
    assert.match(invitation.preview.rule, /独选/);
    assert.equal((await b('hall')).rooms.length, 0);
    await b('hall', { op: 'enter', code });
    await b('hall', { op: 'play', id, seq: 1, value: 3 });
    const read = { op: 'room', id };
    assert.deepEqual((await a('hall', read)).room.rows, []);
    assert.equal((await a('hall', read)).room.difference, '');
    const finish = await a('hall', { op: 'play', id, seq: 1, value: 5 });
    assert.equal(finish.room.difference, '你领先 2 分');
    assert.equal((await b('hall', read)).room.difference, '你落后 2 分');
    await a('hall', { op: 'next', id, seq: 1, stamp: 'again', game: 'number' });
    await a('hall', { op: 'play', id, seq: 2, value: 1 });
    assert.equal(
      (await b('hall', { op: 'play', id, seq: 2, value: 1 })).room.result,
      '都撞号了，平局',
    );
    const pending = await before('request');
    const req = { request: pending.request };
    await before('login', req, 403);
    await rival('status', req, 410);
    const grant = await owner('approve', { code: pending.code });
    await rival('approve', { code: pending.code }, 403);
    assert.equal((await before('status', req)).name, host.name);
    const r = await before('login', req);
    assert.deepEqual(r, {});
    const lateWithdrawal = await owner('withdraw', { id: grant.approval });
    assert.equal(lateWithdrawal.withdrawn, false);
    assert.equal(lateWithdrawal.devices.length, 2);
    const linked = account(c, host.id);
    await linked('login', req, 410);
    await c('hall', { op: 'profile', name: '旧页面', avatar: 1 }, 409, {
      'X-Yipai-Player': fresh.id,
    });
    assert.equal((await c('hall')).me.id, host.id);
    assert.equal((await b('hall')).me.id, guest.id);
    assert.equal((await c('hall', read)).room.past.length, 1);
    assert.equal((await c('hall', read)).room.team.length, 2);
    await c('hall', { op: 'profile', name: '小桥', avatar: 0 });
    assert.equal((await a('boot')).me.name, '小桥');
    server.close();
    server = launch();
    await server.start();
    const { devices } = await owner('devices');
    assert.equal(devices.length, 2);
    assert.ok(devices[0].current && !devices[1].current);
    assert.equal((await c('hall', read)).room.rows.length, 2);
    await rival('revoke', { id: devices[1].id });
    assert.equal((await owner('devices')).devices.length, 2);
    await owner('revoke', { id: devices[1].id });
    await c('hall', read, 403);
    const replacement = await c('hall');
    assert.ok(replacement.sessionExpired && replacement.me.id !== host.id);
    await owner('logout', {}, 400);
    const another = await next('request');
    await owner('approve', { code: another.code });
    await next('login', { request: another.request });
    const recovery = await owner('backup');
    const pendingLogin = account(c, replacement.me.id);
    const late = await pendingLogin('request');
    await owner('approve', { code: late.code });
    const rescue = client(),
      rescueId = (await rescue('hall')).me.id;
    await account(rescue, rescueId)('recover', recovery);
    assert.equal((await rescue('hall')).me.name, '小桥');
    await d('hall', read, 403);
    await a('hall', read, 403);
    await pendingLogin('login', { request: late.request }, 410);
    await b('recover', recovery, 403);
    assert.equal((await b('hall')).me.id, guest.id);
    assert.equal((await account(rescue, host.id)('devices')).devices.length, 1);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('login approvals expire, cancel, stay bound to one browser and require same-origin consent', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-device-expiry-'));
  let time = Date.now();
  const server = platform({ port, dir, publicOrigin, now: () => time });
  try {
    await server.start();
    const a = client(),
      b = client();
    const player = (await a('hall')).me.id,
      target = (await b('hall')).me.id;
    const owner = (op, args, status) =>
      a('account', { player, op, ...args }, status);
    const receiver = (op, args, status) =>
      b('account', { player: target, op, ...args }, status);
    await a('account', { player, op: 'request' }, 403, {
      origin: 'https://other.example.org',
    });
    const x = await receiver('request');
    await receiver('approve', { code: x.code }, 403);
    await receiver('cancel', { request: x.request });
    await owner('approve', { code: x.code }, 403);
    const withdrawn = await receiver('request');
    await owner('approve', { code: withdrawn.code });
    const pending = (await owner('devices')).pending;
    assert.equal(pending.length, 1);
    assert.ok((await owner('withdraw', { id: pending[0].id })).withdrawn);
    await receiver('login', { request: withdrawn.request }, 410);
    const y = await receiver('request');
    await owner('approve', { code: y.code });
    time += 300001;
    await receiver('login', { request: y.request }, 410);
    await receiver('status', { request: y.request }, 410);
    assert.equal((await a('hall')).me.id, player);
    assert.equal((await b('hall')).me.id, target);
    time += 366 * 86400000;
    assert.equal((await a('hall')).sessionExpired, true);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a pre-upgrade player keeps their records and can retire the original browser', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-upgrade-'));
  const file = join(dir, 'play.sqlite');
  const db = new DatabaseSync(file);
  const raw = randomBytes(16).toString('hex');
  const digest = createHash('sha256').update(raw).digest('hex');
  db.exec(
    'CREATE TABLE people(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT, avatar INTEGER, code TEXT UNIQUE)',
  );
  db.prepare('INSERT INTO people VALUES(?,?,?,?,?)').run(
    'original',
    digest,
    '林间',
    0,
    'test-only',
  );
  db.close();
  const server = platform({ port, dir, publicOrigin });
  try {
    await server.start();
    const a = client();
    const headers = { cookie: '__Host-ypplayer=' + raw };
    assert.equal((await a('hall', undefined, 200, headers)).me.name, '林间');
    const devices = await a(
      'account',
      { op: 'devices', player: 'original' },
      200,
      headers,
    );
    assert.equal(devices.devices.length, 1);
    const rename = {
      op: 'rename-device',
      player: 'original',
      name: '我的电脑',
    };
    await a('account', { ...rename, id: 'unknown' }, 404, headers);
    const renamed = await a(
      'account',
      { ...rename, id: devices.devices[0].id },
      200,
      headers,
    );
    assert.equal(renamed.devices[0].label, rename.name);
    assert.equal(renamed.devices[0].device, devices.devices[0].device);
    const check = new DatabaseSync(file, { readOnly: true });
    assert.equal(check.prepare('SELECT token FROM people').get().token, null);
    assert.ok(
      check.prepare('SELECT 1 FROM player_sessions WHERE digest=?').get(digest),
    );
    check.close();
    const step = (op, extra = {}, status = 200) =>
      a('account', { op, player: 'original', ...extra }, status, headers);
    const first = await step('backup');
    assert.ok((await step('devices')).pendingBackup);
    await step('logout', {}, 400);
    const second = await step('backup');
    await step('saved-backup', { receipt: first.receipt }, 409);
    await step('logout', {}, 400);
    for (let i = 0; i < 2; i++) {
      const result = await step('saved-backup', { receipt: second.receipt });
      assert.ok(result.backedUp && !result.pendingBackup);
    }
    await a('account', { op: 'logout', player: 'original' }, 200, headers);
    const visitor = await a('hall', undefined, 200, headers);
    assert.ok(visitor.sessionExpired && visitor.me.id !== 'original');
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
