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
  know: { own: 1 },
  steps: { value: 7800 },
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
    const guest = g.kind === 'know' ? { guess: 1 } : v;
    const done = await b.request('join', { id: invite.id, answer: guest });
    assert.equal(done.state, 'done');
    assert.deepEqual(done.players[0].answer, v);
    assert.deepEqual(
      done,
      await b.request('join', { id: invite.id, answer: guest }),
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

import { dayKey, comparison } from '../public/shared/registry.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
async function connect(p, name, ctx) {
  const env = { YIPAI_URL: origin, YIPAI_AGENT_DIR: join(dir, p.me.id) };
  const { token } = await p.request('pair', { name });
  // Use an asynchronous child so the server can handle its verification call.
  const { spawn } = await import('node:child_process');
  await new Promise((ok, fail) => {
    const child = spawn(process.execPath, ['mcp.mjs', 'pair'], {
      env,
      stdio: ['pipe', 'ignore', 'inherit'],
    });
    child.stdin.end(token);
    child.on('error', fail);
    child.on('exit', (code) => (code ? fail(Error('pair failed')) : ok()));
  });
  const client = new Client({ name: 'qa', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['mcp.mjs'],
      env,
    }),
  );
  ctx.after(() => client.close());
  const { tools } = await client.listTools();
  assert.equal(tools.length, 6);
  return async (tool, args = {}, error = false) => {
    const out = await client.callTool({
      name: 'yipai_' + tool,
      arguments: args,
    });
    assert.equal(
      Boolean(out.isError),
      error,
      tool + ' ' + out.content[0].text.slice(0, 90),
    );
    return error ? null : JSON.parse(out.content[0].text);
  };
}
const proposal = {
  stamp: randomUUID(),
  theme: 5,
  question: '雨停了，先去哪？',
  labels: ['书店', '市集'],
  pick: 0,
  why: '我押书店。',
};
test('two MCP clients play through sealed cards, assignments, feedback and revocation', async (ctx) => {
  const a = await player(),
    b = await player(),
    stranger = await player();
  const ana = await connect(a, '云朵', ctx),
    ben = await connect(b, '小雨', ctx);
  const first = await ana('question', proposal);
  assert.equal((await ana('question', { ...proposal, pick: 1 })).id, first.id);
  const { card } = await a.boot();
  assert.equal(card.id, first.id);
  assert.equal(card.pick, undefined);
  assert.equal(card.why, undefined);
  await stranger.request('pick', { card: card.id, answer: { own: 0 } }, 409);
  const solo = await a.request('pick', { card: card.id, answer: { own: 1 } });
  assert.equal(solo.botGuess, 0);
  assert.equal(solo.why, proposal.why);
  assert.equal(
    (await a.request('pick', { card: card.id, answer: { own: 0 } })).id,
    solo.id,
  );
  await a.request('seek', { id: solo.id }, 400);
  const invite = await a.invite(solo.id),
    r = await b.request('room/' + invite.id);
  assert.equal(r.botGuess, undefined);
  assert.equal(r.why, undefined);
  assert.equal(r.players[0].answer, undefined);
  assert.equal(r.params.botGuess, undefined);
  assert.deepEqual((await ben('desk')).tasks, []);
  await ben('guess', { room: r.id, pick: 0 }, true);
  await b.request('delegate', { id: r.id });
  assert.deepEqual((await ben('desk')).tasks, [
    { room: r.id, question: proposal.question, labels: proposal.labels },
  ]);
  await b.request('delegate', { id: r.id, cancel: true });
  await ben('guess', { room: r.id, pick: 0 }, true);
  await b.request('delegate', { id: r.id });
  await ben('guess', { room: r.id, pick: 1 });
  assert.equal((await ben('guess', { room: r.id, pick: 0 })).pick, 1);
  const done = await a.request('room/' + r.id);
  assert.equal(done.botName, '云朵');
  assert.equal(done.guestAgent, '小雨');
  assert.equal(done.players[1].answer.guess, 1);
  assert.equal((await ana('feedback')).own[0].hit, false);
  assert.deepEqual((await ben('feedback')).guest, [{ room: r.id, hit: true }]);
  const other = await a.invite(solo.id);
  await b.request('delegate', { id: other.id });
  await b.request('join', { id: other.id, answer: { guess: 0 } });
  await ben('guess', { room: other.id, pick: 1 }, true);
  const def = (await ana('templates')).find((t) => t.kind === 'clock');
  const draft = await ana('draft', { definition: def });
  assert.equal(
    (await a.boot()).mine.find((t) => t.id === draft.id).published,
    false,
  );
  assert.ok(!(await stranger.boot()).list.some((t) => t.id === draft.id));
  await a.request('unpair', {});
  await ana('desk', {}, true);
  assert.equal((await a.boot()).agent, null);
});
test('local prediction is fixed before picking, notes do not travel, repeat topics learn', async () => {
  const a = await player(),
    b = await player();
  const card = (await a.boot()).card;
  assert.equal((await a.boot()).card.id, card.id);
  const r = await a.request('pick', { card: card.id, answer: { own: 1 } });
  assert.equal(r.botGuess, 0);
  assert.equal(r.canMeet, true);
  const invite = await a.invite(r.id);
  assert.ok(!(await b.request('room/' + invite.id)).why);
  assert.equal(
    (await b.request('join', { id: invite.id, answer: { guess: 1 } })).botGuess,
    0,
  );
  for (let i = 1; i <= 6; i++) {
    const next = (await a.boot()).card;
    assert.equal(next.q, i % 6);
    const result = await a.request('pick', {
      card: next.id,
      answer: { own: 0 },
    });
    if (i === 6) assert.equal(result.botGuess, 1);
  }
});
test('introductions require opt-in on the same answer and never auto-accept', async () => {
  const [a, b, c] = await Promise.all([player(), player(), player()]);
  const pick = async (p, own) =>
    p.request('pick', { card: (await p.boot()).card.id, answer: { own } });
  const ar = await pick(a, 0),
    br = await pick(b, 0),
    cr = await pick(c, 1);
  await a.request('seek', { id: ar.id });
  assert.equal((await b.boot()).intro, null);
  assert.equal((await c.request('seek', { id: cr.id })).peer, null);
  assert.equal((await b.request('seek', { id: br.id })).peer.id, a.me.id);
  const view = await a.boot();
  assert.equal(view.intro.peer.id, b.me.id);
  assert.equal(view.intro.peer.code, undefined);
  assert.equal(view.edges.length, 0);
  await b.request('friend', { id: a.me.id });
  assert.equal((await a.boot()).edges[0].status, 'pending');
  await a.request('friend', { id: b.me.id });
  assert.equal((await b.boot()).intro, null);
  await c.request('leave', {});
  assert.equal((await c.boot()).intro, null);
});
test('step dates, zero, private reuse, reversible invitations and reply boundaries', async () => {
  const a = await player(),
    b = await player(),
    c = await player();
  const g = base('steps');
  assert.equal(dayKey(new Date(2026, 0, 1, 0, 3)), '2025-12-31');
  assert.equal(dayKey(new Date(2024, 2, 1)), '2024-02-29');
  assert.throws(() =>
    answer({ ...g, config: { metric: 'walk' } }, { value: 1441 }),
  );
  await a.request(
    'play',
    {
      id: g.id,
      version: g.version,
      params: { q: 0, day: '2000-01-01' },
      answer: { value: 1 },
      stamp: randomUUID(),
    },
    400,
  );
  const solo = await a.play(g, { value: 0 });
  assert.equal((await a.request('value/steps')).previous, 0);
  assert.equal((await b.request('value/steps')).previous, null);
  assert.equal((await a.request('value/read')).previous, null);
  const r = await a.invite(solo.id);
  await b.request('join', { id: r.id, answer: { value: 2300 } });
  const s = await b.play(g, { value: 2301 });
  await b.request(
    'invite',
    { id: s.id, to: c.me.id, replyTo: r.id, stamp: randomUUID() },
    400,
  );
  const reply = await b.invite(s.id, { to: a.me.id, replyTo: r.id });
  assert.equal((await a.request('room/' + reply.id)).previous, 0);
  await c.request('room/' + reply.id, undefined, 403);
  await b.request('cancel', { id: reply.id });
  await a.request('room/' + reply.id, undefined, 404);
  assert.deepEqual(comparison(base('clock'), { ms: 3004 }, { ms: 3012 }), {
    win: 1,
    gap: 8,
  });
  assert.equal(comparison(base('clock'), { ms: 2996 }, { ms: 3004 }).win, 0);
  const old = { ...base('know'), config: { theme: -1 } };
  assert.deepEqual(answer(old, { own: 0, guess: 1 }), { own: 0, guess: 1 });
});
