import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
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
    const { code } = await a('recovery', {});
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
