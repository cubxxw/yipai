import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { platform } from '../server.mjs';
import {
  base,
  score,
  validate,
  catalog,
  randomRound,
  answer,
} from '../public/shared/rules.mjs';
const dir = mkdtempSync(join(tmpdir(), 'yipai-test-'));
const opts = {
  dir,
  port: 54817,
  localOnly: true,
  composer: async () => base('story'),
};
let server, origin;
test.before(async () => {
  server = platform(opts);
  origin = await server.start();
});
test.after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
async function player() {
  let cookie = '';
  const request = async (url, body, status = 200) => {
    const res = await fetch(origin + '/api/' + url, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin,
        cookie,
        connection: 'close',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (res.headers.has('set-cookie'))
      cookie = res.headers.get('set-cookie').split(';')[0];
    const data = await res.json();
    assert.equal(res.status, status, url + ' ' + data.error);
    return data;
  };
  const me = (await request('boot')).me;
  return {
    request,
    me,
    boot: () => request('boot'),
    play: (g, a, stamp = randomUUID()) =>
      request('play', {
        id: g.id,
        version: g.version,
        params: randomRound(g),
        answer: a,
        stamp,
      }),
    invite: (id, opt) => request('invite', { id, stamp: randomUUID(), ...opt }),
  };
}
const answers = {
  number: { pick: 5 },
  know: { own: 1, guess: 0 },
  seek: { ms: 2314 },
  clock: { ms: 3100 },
  story: { steps: [0] },
  meet: { pin: [0.65, 0.22] },
  fire: {
    path: [
      [0, 0.82],
      [0.9, 0.4],
    ],
  },
};
test('every official game seals choices and joins once', async () => {
  const a = await player(),
    b = await player(),
    c = await player();
  for (const g of catalog) {
    const v = answers[g.kind],
      solo = await a.play(g, v);
    const invite = await a.invite(solo.id);
    const req = await b.request('room/' + invite.id);
    assert.equal(req.players[0].answer, undefined);
    const done = await b.request('join', { id: invite.id, answer: v });
    assert.equal(done.state, 'done');
    assert.deepEqual(done.players[0].answer, v);
    assert.deepEqual(
      done,
      await b.request('join', { id: invite.id, answer: v }),
    );
    await c.request('room/' + invite.id, undefined, 403);
  }
});
test('friends, directed challenge, three actual players, withdrawn invitation', async () => {
  const a = await player(),
    b = await player(),
    c = await player();
  await a.request('friend', { code: b.me.code });
  assert.equal((await b.boot()).edges[0].status, 'pending');
  await b.request('friend', { id: a.me.id });
  const seed = await a.play(base('number'), answers.number);
  const game = await a.invite(seed.id, { to: b.me.id });
  await c.request('room/' + game.id, undefined, 403);
  assert.equal((await b.boot()).feed[0].played, false);
  await a.request('cancel', { id: game.id });
  assert.equal((await b.boot()).feed.length, 0);
  const r = await a.invite(seed.id, { three: true });
  const mid = await b.request('join', { id: r.id, answer: { pick: 1 } });
  assert.equal(mid.state, 'open');
  assert.equal(mid.players[0].answer, undefined);
  const done = await c.request('join', { id: r.id, answer: { pick: 3 } });
  assert.equal(done.state, 'done');
  assert.equal(done.players.filter((p) => !p.bot).length, 3);
});
test('authoring, immutable snapshot, retry, hide, restart', async () => {
  const a = await player(),
    b = await player();
  const v1 = {
    ...base('number'),
    title: '双人戏',
    config: { numbers: [6, 7, 8], rule: 'twins' },
  };
  const { id } = await a.request('save', { definition: v1, base: 'number' });
  assert.ok(!(await b.boot()).list.some((g) => g.id === id));
  const g = await a.request('save', { id, definition: v1, publish: true });
  const key = randomUUID(),
    r = await b.play({ ...v1, ...g }, { pick: 7 }, key);
  assert.equal((await b.play({ ...v1, ...g }, { pick: 7 }, key)).id, r.id);
  const inv = await b.invite(r.id);
  await a.request('save', { id, definition: base('number'), publish: true });
  await a.request('hide', { id });
  server.close();
  server = platform(opts);
  await server.start();
  const done = await a.request('join', { id: inv.id, answer: { pick: 8 } });
  assert.equal(done.game.version, 1);
  assert.equal(done.game.title, v1.title);
  assert.deepEqual(done.game.config, v1.config);
});
test('all scoring modes and authored branches', () => {
  for (const [m, expected] of Object.entries({
    solo: [0, 0, 3],
    split: [2.5, 2.5, 3],
    twins: [5, 5, 0],
    team: [5, 5, 3],
  }))
    assert.deepEqual(score(m, [5, 5, 3]), expected);
  const g = structuredClone(base('story'));
  g.config.scenes.push(structuredClone(g.config.scenes[0]));
  g.config.scenes[0].choices[0].next = 1;
  assert.equal(validate(g).config.scenes.length, 2);
  assert.throws(() => answer(g, { steps: [0] }));
  assert.deepEqual(answer(g, { steps: [0, 1] }), { steps: [0, 1] });
  g.config.scenes[0].choices[0].next = 0;
  assert.throws(() => validate(g));
});
test('agent creates only a private draft', async () => {
  const a = await player(),
    b = await player();
  await a.request('compose', { idea: 'test' });
  const { job, mine } = await a.boot();
  assert.equal(job.state, 'ready');
  assert.equal(mine[0].published, false);
  assert.ok(!(await b.boot()).list.some((x) => x.id === job.id));
});
