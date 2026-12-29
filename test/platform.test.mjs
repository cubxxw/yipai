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
  const published = (await a.boot()).mine.find((x) => x.id === id);
  await a.request('delete-draft', published, 409);
  const key = randomUUID(),
    r = await b.play({ ...v1, ...g }, { pick: 7 }, key);
  assert.equal((await b.play({ ...v1, ...g }, { pick: 7 }, key)).id, r.id);
  const inv = await b.invite(r.id);
  const firstEdit = {
    id,
    definition: base('number'),
    publish: true,
    expectedModified: published.modified,
  };
  await a.request('save', firstEdit);
  await a.request('save', { ...firstEdit, definition: v1 }, 409);
  await a.request('hide', { id, expectedModified: published.modified }, 409);
  const latest = (await a.boot()).mine.find((x) => x.id === id);
  assert.equal(latest.version, 2);
  await a.request('hide', { id, expectedModified: latest.modified });
  await a.request(
    'save',
    { ...firstEdit, expectedModified: latest.modified },
    409,
  );
  const hidden = (await a.boot()).mine.find((x) => x.id === id);
  await b.request('delete-draft', hidden, 403);
  await a.request('delete-draft', published, 409);
  await a.request('delete-draft', hidden);
  assert(!(await a.boot()).mine.some((x) => x.id === id));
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
  await a.request('received', { ticket: 'previous-task' });
  assert.equal((await a.boot()).job.ticket, job.ticket);
  await a.request('received', { ticket: job.ticket });
  assert.ok(!(await a.boot()).job);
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
  assert.equal(tools.length, 20);
  assert.match(client.getInstructions(), /yipai_discover/);
  assert.ok(tools.some((t) => t.name === 'yipai_solve'));
  const card = tools.find((t) => t.name === 'yipai_table');
  assert.equal(card.annotations.readOnlyHint, true);
  assert.equal(card._meta.ui.resourceUri, 'ui://yipai/table.html');
  const { structuredContent } = await client.callTool({
    name: card.name,
    arguments: {},
  });
  assert.equal(structuredContent.phase, 'start');
  assert.deepEqual(structuredContent.choices, [1, 3, 5]);
  assert.ok(tools.some((t) => t.name === 'yipai_connect'));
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
  assert.equal(draft.open, origin + '/#/edit/' + draft.id);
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

async function simulated(t, run) {
  let time = new Date(2026, 11, 30, 14, 0);
  const restart = async () => {
    server.close();
    server = platform({ ...opts, now: () => +time });
    origin = await server.start();
  };
  await restart();
  try {
    await run((d, h, m = 0) => {
      time = new Date(2026, 11, d, h, m);
    }, restart);
  } finally {
    server.close();
    server = platform(opts);
    origin = await server.start();
  }
}
test('MCP competition: friend proposals wait for confirmation, scoped recording, scheduled brief and revision', async (t) =>
  simulated(t, async (at, restart) => {
    const a = await player(),
      b = await player(),
      c = await player(),
      agent = await connect(a, '小溪', t);
    await a.request('friend', { id: b.me.id });
    await b.request('friend', { id: a.me.id });
    assert.equal((await agent('arena')).friends, undefined);
    const args = { kind: 'run', stamp: randomUUID(), friends: [b.me.id] };
    await agent('start', args, true);
    await a.request('race/social', { on: true });
    assert.equal((await agent('arena')).friends[0].id, b.me.id);
    const { id } = await agent('start', args);
    assert.equal((await agent('start', args)).id, id);
    assert.equal((await b.boot()).arena.invited.length, 0);
    assert.deepEqual((await a.request('race/' + id)).suggested, [b.me.id]);
    const day = '2026-12-30';
    await a.request('race/record', { id, day, value: 6 }, 400);
    await a.request('race/invite', { id, friends: [b.me.id] });
    await c.request('race/' + id, undefined, 403);
    await c.request('race/join', { id }, 403);
    await b.request('race/join', { id });
    await agent('standings', { id }, true);
    await a.request('race/track', { id, on: true });
    assert.equal((await agent('standings', { id })).today.status, 'live');
    const log = { id, day, value: 5.26 };
    await agent('log', log);
    await agent('log', log);
    await agent('log', { ...log, value: 5.27 }, true);
    await b.request('race/record', { id, day, value: 5.29 });
    assert.equal((await agent('standings', { id })).today.gap, 0.03);
    await agent('schedule', {
      id,
      kind: 'progress',
      atTime: '16:20',
      enabled: true,
    });
    at(30, 16, 19);
    server.tick();
    assert.equal((await agent('reports', { id })).items.length, 0);
    at(30, 16, 20);
    server.tick();
    server.tick();
    const progress = (await agent('reports', { id })).items;
    assert.equal(progress.length, 1);
    assert.match(progress[0].text, /0.03 公里/);
    at(31, 8, 10);
    await restart();
    const morning = (await agent('reports', { id })).items[0];
    assert.equal(morning.kind, 'result');
    assert.match(morning.text, /你落后/);
    await agent('brief', {
      report: morning.id,
      version: 1,
      note: '差了 30 米。',
    });
    assert.equal((await a.boot()).arena.reports[0].note, '差了 30 米。');
    assert.ok((await b.boot()).arena.reports.every((x) => !x.note));
    await agent('log', { ...log, value: 5.31, revision: 1 });
    const fixed = (await agent('reports', { id })).items[0];
    assert.equal(fixed.id, morning.id);
    assert.equal(fixed.version, 2);
    assert.equal(fixed.note, null);
    assert.match(fixed.text, /你赢了/);
    assert.equal((await agent('standings', { id })).standings[0].id, a.me.id);
    await agent(
      'brief',
      { report: morning.id, version: 1, note: '旧结果' },
      true,
    );
    await a.request('race/track', { id, on: false });
    await agent('standings', { id }, true);
    assert.deepEqual((await agent('reports', { id })).items, []);
    await a.request('unpair', {});
    await agent('arena', {}, true);
  }));
test('three walkers: pending is not zero, ties, late scores, new members and paused schedule across new year', async (t) =>
  simulated(t, async (at, restart) => {
    const a = await player(),
      b = await player(),
      c = await player(),
      d = await player();
    const { id } = await a.request('race/create', {
      kind: 'walk',
      stamp: randomUUID(),
    });
    const { access } = await a.request('race/link', { id });
    assert.equal((await b.request('entry/' + access)).today, undefined);
    for (const p of [b, c]) await p.request('race/join', { id, access });
    let day = '2026-12-30';
    await b.request('race/record', { id, day, value: 1441 }, 400);
    await b.request('race/record', { id, day, value: 4.5 }, 400);
    await b.request('race/record', { id, day: '2026-12-31', value: 1 }, 400);
    await a.request('race/record', { id, day, value: 50 });
    await b.request('race/record', { id, day, value: 50 });
    await a.request('race/schedule', {
      id,
      kind: 'progress',
      atTime: '18:00',
      enabled: false,
    });
    at(31, 9);
    server.tick();
    const detail = () => a.request('race/' + id);
    await c.request(
      'race/record',
      { id, day, value: 32, todayOnly: true },
      409,
    );
    assert.equal((await detail()).history[0].status, 'pending');
    await c.request('race/record', { id, day, value: 0 });
    const tie = await detail();
    assert.equal(tie.history[0].status, 'draw');
    assert.deepEqual(
      tie.history[0].board.map((x) => x.place),
      [1, 1, 3],
    );
    assert.equal(tie.standings.find((x) => x.id === c.me.id).losses, 1);
    await c.request('race/record', { id, day, value: 51, revision: 1 });
    await d.request('race/join', { id, access });
    assert.equal((await d.request('race/' + id)).history.length, 0);
    assert.equal((await d.request('race/' + id)).standings[0].value, 1);
    await d.request('race/record', { id, day, value: 50 }, 400);
    await a.request('race/link', { id, off: true });
    await d.request('entry/' + access, undefined, 404);
    at(33, 21);
    await restart();
    server.tick();
    const items = (await a.boot()).arena.reports;
    assert.deepEqual(
      items.map((x) => x.day),
      ['2027-01-01', '2026-12-31', '2026-12-30'],
    );
    assert.equal(items[2].version, 3);
    await d.request('race/leave', { id });
    await d.request('race/' + id, undefined, 403);
    await a.request('race/end', { id });
    at(34, 22);
    server.tick();
    assert.equal((await a.boot()).arena.reports.length, 3);
  }));
test('custom low wins and links reveal no scores; a failed invite does not leave a contest', async (t) =>
  simulated(t, async (at) => {
    const a = await player(),
      b = await player();
    const args = {
      kind: 'custom',
      title: '收拾书桌耗时',
      direction: 'low',
      unit: '秒',
      stamp: randomUUID(),
    };
    await a.request('race/create', { ...args, friends: [b.me.id] }, 403);
    assert.equal((await a.boot()).arena.live.length, 0);
    const { id } = await a.request('race/create', args);
    const { access } = await a.request('race/link', { id });
    await b.request('race/join', { id, access });
    const day = '2026-12-30';
    await a.request('race/record', { id, day, value: 13.4 });
    await b.request('race/record', { id, day, value: 9.35 });
    at(31, 1);
    const r = await b.request('race/' + id);
    assert.equal(r.history[0].gap, 4.05);
    assert.equal(r.standings[0].id, b.me.id);
  }));
import { eventFeed } from '../lib/watch.mjs';
test('agent event stream emits new records and corrected report versions only', () => {
  const feed = eventFeed();
  const arena = {
    competitions: [
      {
        id: 'walk',
        today: { day: '2026-12-30', board: [{ id: 'you', revision: 1 }] },
      },
    ],
    reports: [{ id: 2, version: 1 }],
  };
  assert.equal(feed(arena).length, 2);
  assert.deepEqual(feed(arena), []);
  arena.competitions[0].today.board[0].revision++;
  assert.equal(feed(arena)[0].type, 'standings');
  arena.reports[0].version++;
  assert.equal(feed(arena)[0].type, 'report');
  assert.deepEqual(feed({ competitions: [], reports: [] }), []);
});

import { cycle } from '../lib/runner.mjs';
test('personal agents sync totals, overtake, receive reports, and retry delivery without the UI', async (t) =>
  simulated(t, async (at, restart) => {
    at(30, 16, 0);
    const a = await player(),
      b = await player();
    const alice = await connect(a, '甲助手', t),
      bob = await connect(b, '乙助手', t);
    const { id } = await a.request('race/create', {
      kind: 'walk',
      stamp: randomUUID(),
    });
    const { access } = await a.request('race/link', { id });
    await a.request('race/track', { id, on: true });
    assert.deepEqual((await alice('sync')).jobs[0].days, []);
    await b.request('race/join', { id, access });
    assert.equal((await bob('sync')).jobs.length, 0);
    await b.request('race/track', { id, on: true });
    const day = '2026-12-30';
    const sample = (value, min = 0) => ({
      id,
      day,
      kind: 'walk',
      unit: '分钟',
      value,
      asOf: new Date(2026, 11, 30, 16, min).toISOString(),
    });
    const post = async (agent, ...readings) => agent('sync', { readings });
    const first = await post(
      alice,
      sample(28),
      { ...sample(2), unit: '公里' },
      sample(12),
    );
    assert.deepEqual(
      first.outcomes.map((r) => r.status),
      ['written', 'rejected', 'rejected'],
    );
    assert.equal(first.jobs[0].score.missing, 1);
    assert.equal(
      (await post(alice, sample(28))).outcomes[0].status,
      'unchanged',
    );
    await post(bob, sample(42));
    assert.match((await alice('sync')).jobs[0].score.hint, /再走 15 分钟/);
    at(30, 16, 12);
    const later = await post(
      alice,
      sample(43, 10),
      sample(42, 4),
      sample(5, 11),
    );
    assert.deepEqual(
      later.outcomes.map((r) => r.status),
      ['written', 'stale', 'needs_correction'],
    );
    assert.equal(later.jobs[0].score.place, 1);
    assert.equal(later.jobs[0].score.change, 1);
    assert.equal(later.jobs[0].score.value, 43);
    assert.equal((await bob('sync')).jobs[0].score.change, -1);
    assert.equal(
      (await alice('sync', { ids: [], readings: [sample(90, 11)] })).outcomes[0]
        .status,
      'rejected',
    );
    at(30, 20, 1);
    server.tick();
    const firstRun = await alice('sync');
    assert.equal(firstRun.deliveries.length, 1);
    const message = firstRun.deliveries[0];
    assert.match(message.text, /领先 1 分钟/);
    await a.request('race/read', {});
    const broken = await cycle(alice, {
      read: async () => {
        throw Error('source offline');
      },
      deliver: async () => {
        throw Error('offline');
      },
    });
    assert.deepEqual(broken.faults, ['source', 'delivery']);
    await restart();
    const delivered = [];
    const run = () =>
      cycle(alice, {
        read: async (context) => {
          assert.deepEqual(Object.keys(context.jobs[0]).sort(), [
            'days',
            'id',
            'kind',
            'unit',
          ]);
          return [sample(43, 10)];
        },
        deliver: async (d) => {
          delivered.push(d.key);
        },
      });
    assert.equal((await run()).sent, 1);
    assert.equal((await run()).sent, 0);
    assert.deepEqual(delivered, [message.key]);
    assert.equal((await bob('sync')).deliveries.length, 1);
    at(31, 8, 1);
    server.tick();
    const next = await alice('sync');
    assert.equal(next.deliveries.length, 1);
    assert.match(next.jobs[0].previous.summary, /你赢了/);
    const morning = next.deliveries[0];
    await alice('ack', { keys: [morning.key] });
    await post(bob, sample(55, 35));
    const correction = (await alice('sync')).deliveries[0];
    assert.equal(correction.corrected, true);
    assert.match(correction.text, /落后 12 分钟/);
    assert.deepEqual(
      (await alice('ack', { keys: [morning.key] })).accepted,
      [],
    );
    assert.equal((await alice('sync')).deliveries[0].key, correction.key);
    await a.request('race/record', { id, day, value: 65, revision: 2 });
    assert.equal(
      (await post(alice, sample(99, 59))).outcomes[0].status,
      'protected',
    );
    await a.request('race/track', { id, on: false });
    const revoked = await post(alice, sample(88, 59));
    assert.deepEqual(
      [revoked.jobs, revoked.deliveries, revoked.outcomes[0].status],
      [[], [], 'rejected'],
    );
    await a.request('race/track', { id, on: true });
    assert.equal((await alice('sync')).deliveries.length, 0);
    await a.request('race/end', { id });
    assert.equal((await bob('sync')).jobs.length, 0);
  }));

test('two MCP clients see one identical private exam and can submit once per grant', async (ctx) => {
  const a = await player(),
    b = await player();
  const left = await connect(a, '阿梨', ctx),
    right = await connect(b, '小石', ctx);
  const { room, agent } = await a.request('hall', {
    op: 'create',
    stamp: randomUUID(),
    game: 'exam',
  });
  const join = await b.request('hall', { op: 'enter', code: room.code });
  const grant = { op: 'delegate', id: room.id, seq: room.seq, on: true };
  await a.request('hall', { ...grant, agent: agent.id });
  assert.deepEqual((await right('desk')).duels, []);
  await b.request('hall', { ...grant, agent: join.agent.id });
  const [q] = (await left('desk')).duels;
  assert.deepEqual([q], (await right('desk')).duels);
  const solve = { room: q.room, seq: q.seq, pick: 3, reason: '测试用回答' };
  await left('solve', solve);
  assert.deepEqual((await left('desk')).duels, []);
  assert.deepEqual((await right('desk')).duels, [q]);
  await left('solve', { ...solve, pick: 0 }, true);
  await right('solve', { ...solve, pick: 0 });
  const result = (await b.request('hall', { op: 'room', id: room.id })).room;
  assert.equal(result.sealed, true);
  assert.deepEqual(
    result.rows.map((x) => x.source),
    ['Agent · 小石', 'Agent · 阿梨'],
  );
});
