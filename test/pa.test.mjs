// Use only two disposable players. Never log the token, browser cookie or room link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { platform } from '../server.mjs';
import { connectionTask } from '../wechat/miniprogram/utils/relay.js';

async function setup(t, port) {
  const dir = mkdtempSync(join(tmpdir(), 'yipai-pa-'));
  const agentDir = join(dir, 'pa');
  let now = new Date(2026, 11, 28, 19, 30).getTime();
  const server = platform({ port, dir, localOnly: true, now: () => now });
  const origin = await server.start();
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function cli(name, input = {}, exit = 0, extra = []) {
    return new Promise((resolve, reject) => {
      const p = spawn(
        process.execPath,
        ['mcp.mjs', ...(name === 'tools' ? [name] : ['call', name]), ...extra],
        {
          env: {
            PATH: process.env.PATH,
            YIPAI_URL: origin,
            YIPAI_AGENT_DIR: agentDir,
          },
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
      let out = '',
        err = '';
      p.stdout.setEncoding('utf8').on('data', (s) => (out += s));
      p.stderr.setEncoding('utf8').on('data', (s) => (err += s));
      p.on('error', reject);
      p.on('close', (code) => {
        try {
          assert.equal(code, exit, name);
          assert(!(exit ? out : err), 'unexpected output stream');
          const data = JSON.parse(exit ? err : out);
          assert(!('token' in data));
          resolve(data);
        } catch (e) {
          reject(e);
        }
      });
      p.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
    });
  }
  async function api(path, data, headers = {}, status = 200) {
    const response = await fetch(origin + '/api/' + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json; charset=UTF-8',
        ...headers,
      },
      body: JSON.stringify(data),
    });
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }
  async function player(name) {
    const r = await fetch(origin + '/api/hall');
    const { me } = await r.json();
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const post = (path, data) =>
      api(path, data, { origin, cookie, 'content-type': 'application/json' });
    const hall = (op, data = {}) => post('hall', { op, ...data });
    await hall('profile', { name, avatar: 1 });
    return { ...me, cookie, hall, post };
  }
  async function remote(owner) {
    const { code, token } = await api(
      'agent/v1/connect',
      {},
      { 'content-type': 'application/json' },
    );
    const auth = { authorization: 'Bearer ' + token };
    const pa = async (action, data = {}, status = 200) => {
      const result = await api('pa/' + action, data, auth, status);
      assert(!JSON.stringify(result).includes(token));
      return result;
    };
    const rpc = async (method, params = {}, status = 200) =>
      api(
        'mcp',
        { jsonrpc: '2.0', id: 1, method, params },
        { ...auth, accept: 'application/json, text/event-stream' },
        status,
      );
    const mcp = async (action, args = {}, error = false) => {
      const { result } = await rpc('tools/call', {
        name: 'yipai_' + action,
        arguments: args,
      });
      assert.equal(!!result.isError, error, action);
      if (error) return;
      assert(!JSON.stringify(result).includes(token));
      const text = JSON.parse(result.content[0].text);
      assert.deepEqual(
        result.structuredContent,
        action === 'schedule'
          ? { plans: text }
          : action === 'templates'
            ? { templates: text }
            : text,
      );
      return result.structuredContent;
    };
    await pa('arena', {}, 403);
    const { agent } = await owner.hall('confirm-device', { code });
    return { agent, auth, rpc, mcp, pa };
  }
  return {
    origin,
    api,
    player,
    remote,
    cli,
    agentDir,
    evening() {
      now = new Date(2026, 11, 28, 20, 1).getTime();
      server.tick();
    },
  };
}

test('PA tools, public links and OpenAPI reflect only the supported entry points', async (t) => {
  const { api, cli, origin, agentDir, remote, player } = await setup(t, 54987);
  const { tools } = await cli('tools');
  const spec = await api('pa/openapi.json');
  assert.equal(spec.openapi, '3.1.0');
  assert.equal(spec.servers[0].url, origin);
  const paths = spec.paths;
  assert.deepEqual(paths['/api/pa/games'].get.security, []);
  assert(!paths['/api/pa/connect'] && !paths['/api/pa/pick']);
  for (const tool of tools.filter((t) => t.name !== 'yipai_connect')) {
    const operation = paths['/api/pa/' + tool.name.slice(6)].post;
    assert.equal(operation.operationId, tool.name);
    assert.deepEqual(operation.security, [{ personalAgent: [] }]);
    const { $schema, ...schema } = tool.inputSchema;
    assert.deepEqual(
      operation.requestBody.content['application/json'].schema,
      schema,
    );
  }
  const sample = await api('pa/games?style=agents&players=2');
  assert.deepEqual(
    sample,
    await cli('yipai_discover', { style: 'agents', players: 2 }),
  );
  assert.deepEqual(
    sample.games.map((g) => g.id),
    ['exam', 'twist'],
  );
  assert.equal(sample.mode, 'public');
  const prompt = connectionTask(origin);
  assert(
    prompt.includes(origin + '/api/pa/games?players=2') &&
      !prompt.includes('#connect='),
  );
  assert.equal((await api('pa/games?players=2')).games.length, 10);
  const many = await api('pa/games?players=3&style=agents');
  assert(many.note && many.games.every((g) => g.players !== '2'));
  for (const query of [
    'players=1',
    'players=2&players=4',
    'players=2.1',
    'friend=hidden',
    'style=unknown',
    'send=true',
  ])
    await api('pa/games?' + query, undefined, {}, 400);
  assert.equal((await cli('discover', { players: '2' }, 1)).status, 400);
  // A misplaced scope on the command line must not become an unfiltered sync.
  const misplaced = await cli('sync', {}, 1, ['{"ids":["private_id"]}']);
  assert.equal(misplaced.status, 400);
  assert(!misplaced.error.includes('private_id'));
  assert(
    !(await cli('invite', '{"private_note":"unfinished', 1)).error.includes(
      'private_note',
    ),
  );
  await cli('../connect', {}, 1);
  await cli('arena', {}, 1);
  assert(!existsSync(agentDir));
  const a = await player('小北');
  const { auth, rpc, pa } = await remote(a);
  const names = (await rpc('tools/list')).result.tools.map((t) => t.name);
  assert.deepEqual(
    names.filter((n) => n !== 'yipai_table').sort(),
    tools
      .map((t) => t.name)
      .filter((n) => n !== 'yipai_connect')
      .sort(),
  );
  assert.equal((await pa('discover')).mode, 'paired');
  assert(!('friends' in (await pa('arena'))));
  await a.hall('social', { on: true });
  const entry = await api('pa/games?destination=records', undefined, {
    ...auth,
    cookie: a.cookie,
  });
  assert.equal(entry.open, origin + '/mini.html#records');
  assert(!entry.records && !entry.friends);
  assert.equal((await a.hall('home')).rooms.length, 0);
  await api('pa/arena', {}, {}, 401);
  await api(
    'pa/arena',
    {},
    { authorization: 'Table ' + randomBytes(32).toString('hex') },
    401,
  );
  await api('pa/arena', {}, { ...auth, cookie: a.cookie }, 403);
  await api('pa/arena', {}, { ...auth, origin }, 403);
  await api('pa/connect', {}, auth, 404);
  await api('pa/pick', {}, auth, 404);
  await api('pa/sync?ids=x', {}, auth, 400);
  await pa('sync', { id: 'typo' }, 400);
  await a.hall('unpair');
  await pa('templates', {}, 403);
  await pa('arena', {}, 403);
  await rpc('tools/list', {}, 403);
});

test('CLI host and OpenAPI guest play a delegated challenge, then follow a scoped race over remote MCP', async (t) => {
  const { cli, origin, player, remote, evening } = await setup(t, 54988);
  const a = await player('阿澄'),
    b = await player('小北');
  const ticket = await cli('yipai_connect');
  assert.equal(ticket.connected, false);
  assert(!ticket.token);
  const host = (await a.hall('confirm-device', { code: ticket.code })).agent;
  const { pa, mcp, agent } = await remote(b);
  assert.equal((await cli('arena')).me, a.id);
  await a.hall('friend', { code: b.code });
  await b.hall('friend', { id: a.id });
  await a.hall('social', { on: true });
  await b.hall('social', { on: true });
  const req = {
    game: 'twist',
    stamp: 'round-one',
    friends: [b.id],
    send: true,
    challenge: {
      question: '哪一项能被两个人平分？',
      a: '三张票',
      b: '四张票',
      correct: 1,
      why: '每人两张。',
    },
  };
  const plan = await cli('invite', req);
  assert.equal(plan.state, 'pending');
  assert.deepEqual((await pa('discover')).inbox, []);
  await a.hall('decide-plan', {
    plan: plan.plan,
    agent: host.id,
    approve: true,
  });
  const sent = await cli('invite', req);
  assert.equal(sent.state, 'sent');
  const inbox = (await pa('discover')).inbox;
  assert.equal(inbox.length, 1);
  assert(!JSON.stringify(inbox).includes(req.challenge.question));
  const { room } = await b.hall('enter', { id: sent.open.split('=')[1] });
  assert.deepEqual((await pa('desk')).duels, []);
  await b.hall('delegate', { agent: agent.id, id: room.id, seq: 1, on: true });
  const [q] = (await pa('desk')).duels;
  assert.equal(q.question, req.challenge.question);
  assert(!JSON.stringify(q).includes(req.challenge.why));
  const answer = { room: q.room, seq: q.seq, pick: 1, reason: '每人两张' };
  assert.deepEqual(await pa('solve', answer), await mcp('solve', answer));
  assert.equal((await a.hall('room', { id: room.id })).room.result, '挑战成功');
  assert.equal(
    (await cli('discover', { friend: b.id })).suggestions[0].id,
    'exam',
  );
  assert.equal(
    (await mcp('discover', { destination: 'records' })).records.total,
    1,
  );

  const start = { kind: 'walk', friends: [a.id], stamp: 'one-week' };
  const { id, open } = await mcp('start', start);
  assert.equal(open, origin + '/#/race/' + id);
  assert.equal((await pa('start', start)).id, id);
  await b.post('race/invite', { id, friends: [a.id] });
  await a.post('race/join', { id });
  await mcp('standings', { id }, true);
  await b.post('race/track', { id, on: true, readOnly: true });
  const { clock, jobs } = await pa('sync', { ids: [id] });
  assert.equal(jobs[0].readOnly, true);
  const score = { id, day: clock.day, value: 28 };
  await mcp('log', score, true);
  await pa('log', score, 403);
  const schedule = { id, kind: 'progress', atTime: '20:00', enabled: true };
  await mcp('schedule', schedule, true);
  await b.post('race/track', { id, on: true, readOnly: false });
  await a.post('race/record', { ...score, value: 42 });
  await mcp('log', score);
  assert.equal((await pa('standings', { id })).today.gap, 14);
  assert.equal((await mcp('schedule', schedule)).plans.length, 2);
  evening();
  const [delivery] = (await mcp('sync', { ids: [id] })).deliveries;
  assert.equal(delivery.card.url, open);
  assert.equal(
    (await pa('sync', { ids: [id] })).deliveries[0].key,
    delivery.key,
  );
  assert.deepEqual((await pa('ack', { keys: [delivery.key] })).accepted, [
    delivery.key,
  ]);
  assert.deepEqual((await mcp('sync')).deliveries, []);
  assert.deepEqual(await mcp('templates'), await pa('templates'));
  await b.post('race/track', { id, on: false });
  assert.deepEqual((await pa('sync')).jobs, []);
  await mcp('standings', { id }, true);
  await a.hall('unpair');
  await cli('desk', {}, 1);
});
