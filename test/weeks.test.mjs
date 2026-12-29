import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function scenario(t) {
  const dir = mkdtempSync(join(tmpdir(), 'yipai-week-'));
  let now, server, url;
  const set = (n, h = 16, min = 0) => {
    now = +new Date(2026, 11, 26 + n, h, min);
  };
  set(0);
  async function restart() {
    if (server) server.close();
    server = platform({ port: 54841, dir, localOnly: true, now: () => now });
    url = await server.start();
  }
  await restart();
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function player(name) {
    let cookie = '';
    async function call(path, data, status = 200, token) {
      const res = await fetch(url + '/api/' + path, {
        method: data ? 'POST' : 'GET',
        headers: {
          connection: 'close',
          ...(path.startsWith('agent/') ? {} : { origin: url, cookie }),
          ...(token ? { authorization: 'Bearer ' + token } : {}),
          'content-type': 'application/json',
        },
        body: JSON.stringify(data),
      });
      if (res.headers.has('set-cookie'))
        cookie = res.headers.get('set-cookie').split(';')[0];
      const result = await res.json();
      assert.equal(res.status, status, path + ' ' + (result.error || ''));
      return result;
    }
    call.me = (await call('boot')).me.id;
    await call('profile', { name, avatar: 1 });
    return call;
  }
  const a = await player('小北'),
    b = await player('阿夏'),
    c = await player('山雀');
  return {
    a,
    b,
    c,
    set,
    tick: () => server.tick(),
    restart,
    dir,
    url,
    stamp: () => new Date(now).toISOString(),
  };
}

test('seven daily duels, catch-up, final receipt, secret decisions and a new independent week', async (t) => {
  const { a, b, c, set, tick, restart, stamp } = await scenario(t);
  const A = await a('agent/v1/connect', {});
  let B;
  const agent = (op, args = {}, status = 200) =>
    a('agent/v1/' + op, args, status, A.token);
  const other = (op, args = {}) => b('agent/v1/' + op, args, 200, B.token);
  const { id } = await a('race/create', {
    kind: 'walk',
    stamp: 'one',
    mode: 'wins',
    connectCode: A.code,
  });
  const { access } = await a('race/link', { id });
  const detail = () => a('race/' + id);
  assert.equal((await detail()).week.state, 'waiting');
  assert.deepEqual((await agent('sync')).jobs[0].days, []);
  await c('confirm-device', { code: A.code }, 400);
  set(1);
  B = await b('agent/v1/connect', {});
  await b('race/join', { id, access: 'wrong', connectCode: B.code }, 403);
  assert.equal((await b('boot')).agent, null);
  await b('race/join', { id, access, connectCode: B.code });
  const { week } = await detail();
  assert.equal(week.start, '2026-12-27');
  assert.equal(week.last, '2027-01-02');
  assert.equal((await other('sync')).jobs.length, 1);
  await c('race/' + id, undefined, 403);
  await a('race/record', { id, day: '2026-12-26', value: 30 }, 400);
  const read = (day, value) => ({
    id,
    day,
    value,
    unit: '分钟',
    kind: 'walk',
    asOf: stamp(),
  });
  const points = [
    [37, 31],
    [23, 32],
    [34, 30],
    [36, 41],
    [38, 26],
    [38, 39],
    [28, 42],
  ];
  for (const [i, [left, right]] of points.entries()) {
    set(i + 1);
    const day = week.dates[i];
    assert.equal(
      (await agent('sync', { readings: [read(day, left)] })).outcomes[0].status,
      'written',
    );
    await other('sync', { readings: [read(day, right)] });
    if (i === 1) await c('race/join', { id, access }, 409);
    if (i === 3) await restart();
    tick();
  }
  assert.equal((await detail()).week.brief, '3 ∶ 3');
  assert.match((await agent('sync')).jobs[0].score.hint, /15 分钟/);
  set(7, 19, 31);
  const updated = await agent('sync', { readings: [read(week.last, 43)] });
  assert.equal(updated.jobs[0].score.place, 1);
  const chase = (await other('sync')).deliveries.find(
    (x) => x.kind === 'change',
  );
  assert.match(chase.text, /2 分钟/);
  await other('ack', { keys: [chase.key] });
  assert.equal(
    (await other('sync')).deliveries.some((x) => x.kind === 'change'),
    false,
  );
  await a('race/say', { id, body: 'hello', stamp: 'msg' });
  await a('race/say', { id, body: 'hello', stamp: 'msg' });
  assert.equal((await b('race/' + id)).messages.length, 1);
  assert.equal((await agent('standings', { id })).messages, undefined);
  set(8, 7, 59);
  tick();
  assert.equal((await detail()).week.state, 'closing');
  assert.deepEqual((await agent('sync')).jobs[0].days, [week.last]);
  await a('race/record', { id, day: '2027-01-03', value: 10 }, 400);
  set(8, 8);
  await restart();
  tick();
  const final = await detail();
  assert.equal(final.week.state, 'final');
  assert.equal(final.week.brief, '4 ∶ 3');
  assert.equal(final.week.winner, a.me);
  assert.equal(final.history.length, 6);
  const post = await agent('sync');
  assert.equal(post.jobs.length, 0);
  assert.equal(post.deliveries.length, 1);
  assert.match(post.deliveries[0].text, /你赢了这周/);
  assert.equal(post.deliveries[0].card.status, 'weekly');
  assert.match(post.deliveries[0].card.headline, /你赢了这周/);
  await agent('ack', { keys: [post.deliveries[0].key] });
  assert.equal((await agent('sync')).deliveries.length, 0);
  await a('race/record', { id, day: week.last, value: 20, revision: 2 }, 400);
  const before = await b('race/' + id);
  const tracking = (await a('boot')).agent.id;
  await a('race/renew', { id, on: true, tracking });
  assert.deepEqual(await b('race/' + id), before);
  assert.equal((await detail()).week.optedIn, true);
  await a('race/renew', { id, on: false });
  assert.equal((await detail()).week.optedIn, false);
  await a('race/renew', { id, on: true, tracking });
  await other('sync');
  await c('race/renew', { id, on: true }, 403);
  const next = await b('race/renew', { id, on: true });
  assert.notEqual(next.id, id);
  assert.equal((await a('race/renew', { id, on: true })).id, next.id);
  assert.equal((await agent('sync')).jobs[0].id, next.id);
  assert.equal((await other('sync')).jobs.length, 0);
  assert.equal((await a('race/' + next.id)).week.start, '2027-01-03');
  assert.equal((await a('race/' + next.id)).messages.length, 0);
  assert.equal((await a('race/' + next.id)).today.missing.length, 2);
  await a('race/link', { id: next.id }, 409);
});

test('first-time MCP connect exposes only a short code. It expires and cannot be reused', async (t) => {
  const { a, b, c, url, dir, set } = await scenario(t);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['mcp.mjs'],
      env: { YIPAI_URL: url, YIPAI_AGENT_DIR: join(dir, 'personal') },
    }),
  );
  t.after(() => client.close());
  const invoke = async (name) =>
    JSON.parse(
      (await client.callTool({ name: 'yipai_' + name, arguments: {} }))
        .content[0].text,
    );
  const ticket = await invoke('connect');
  assert.match(ticket.code, /^[A-F0-9]{5}-[A-F0-9]{5}$/);
  assert.ok(!JSON.stringify(ticket).includes('token'));
  assert.equal(
    ticket.open,
    url + '/mini.html#connect=' + ticket.code.replace('-', ''),
  );
  assert.deepEqual(await invoke('connect'), ticket);
  const expired = await a('agent/v1/connect', {});
  await a('confirm-device', { code: ticket.code });
  await b('confirm-device', { code: ticket.code }, 400);
  assert.equal((await invoke('arena')).me, a.me);
  assert.equal((await invoke('connect')).connected, true);
  set(0, 16, 10);
  await c('confirm-device', { code: expired.code }, 400);
});

test('total distance, ties, missing values, cooperative days, private reminders and late expiry', async (t) => {
  const { a, b, c, set, tick } = await scenario(t);
  async function create(mode, kind) {
    const { id } = await a('race/create', { kind, mode, stamp: mode });
    const { access } = await a('race/link', { id });
    await b('race/join', { id, access });
    await c('race/join', { id, access });
    return id;
  }
  const total = await create('total', 'run'),
    together = await create('together', 'walk'),
    wins = await create('wins', 'walk');
  for (const [index, p] of [a, b, c].entries()) {
    for (const [id, values] of [
      [total, [1.1, 1.2, 0]],
      [together, [2, 3, 4]],
      [wins, [5, 5, 4]],
    ])
      await p('race/record', { id, day: '2026-12-26', value: values[index] });
  }
  set(1);
  await a('race/record', { id: total, day: '2026-12-27', value: 99 });
  await a('race/plans', {
    id: wins,
    plans: ['result', 'progress'].map((kind) => ({
      kind,
      enabled: false,
      atTime: '07:00',
    })),
  });
  set(7);
  tick();
  const r = await a('race/' + total);
  assert.equal(r.standings[0].value, 1.2);
  assert.equal(r.week.completed, 1);
  assert.equal(r.week.winner, b.me);
  assert.equal(
    (await a('race/' + together)).week.headline,
    '你们一起完成了 1 天',
  );
  assert.equal((await a('race/' + wins)).week.winner, null);
  assert.equal(
    (await a('boot')).arena.reports.some((x) => x.contest === wins),
    false,
  );
  await a('race/renew', { id: total, on: true });
  await b('race/renew', { id: total, on: true });
  assert.equal((await a('race/' + total)).week.next, null);
  set(8);
  tick();
  await c('race/renew', { id: total, on: true }, 400);
  assert.ok(!(await a('race/' + total)).week.canRenew);
});
