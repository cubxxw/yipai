import { test } from 'node:test';
import { eventFeed } from '../lib/watch.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { platform } from '../server.mjs';

test('play discovery, approval and direct friend invitations through two MCP transports', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yipai-picks-'));
  const server = platform({ dir, port: 54897, localOnly: true });
  const origin = await server.start();
  const clients = [];
  t.after(async () => {
    for (const c of clients) await c.close();
    server.close();
    rmSync(dir, { force: true, recursive: true });
  });
  async function http(path, b, h = {}, status = 200) {
    const res = await fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...h },
      body: JSON.stringify(b),
    });
    const r = await res.json();
    assert.equal(res.status, status, [path, b.op, r.error].join(' '));
    return r;
  }
  async function person(name) {
    const res = await fetch(origin + '/api/hall');
    const { me } = await res.json();
    const hall = (b, status) =>
      http(
        'hall',
        b,
        { origin, cookie: res.headers.get('set-cookie').split(';')[0] },
        status,
      );
    await hall({ op: 'profile', name, avatar: 1 });
    return { ...me, hall };
  }
  async function client(transport) {
    const c = new Client({ name: 'play-test', version: '1' });
    await c.connect(transport);
    clients.push(c);
    assert.match(c.getInstructions(), /yipai_discover/);
    const tools = (await c.listTools()).tools;
    assert.equal(
      tools.find((x) => x.name === 'yipai_discover').annotations.readOnlyHint,
      true,
    );
    const doc = JSON.parse(
      (await c.readResource({ uri: 'yipai://play/guide' })).contents[0].text,
    );
    assert.equal(doc.games.length, 10);
    assert(!JSON.stringify(doc).includes('阿航'));
    const call = async (op, args = {}, error = false) => {
      const r = await c.callTool({ name: 'yipai_' + op, arguments: args });
      assert.equal(
        !!r.isError,
        error,
        op + (r.isError ? ' ' + r.content[0].text : ''),
      );
      if (error) return;
      return r.structuredContent || JSON.parse(r.content[0].text);
    };
    return { tools, call };
  }
  const remote = (token) =>
    client(
      new StreamableHTTPClientTransport(
        new URL(origin + '/api/mcp'),
        token
          ? { requestInit: { headers: { Authorization: 'Bearer ' + token } } }
          : {},
      ),
    );
  const A = await person('阿航'),
    B = await person('阿澈'),
    C = await person('小北'),
    D = await person('陌生人');
  const priv = await client(
    new StdioClientTransport({
      command: process.execPath,
      args: ['mcp.mjs'],
      env: { YIPAI_URL: origin, YIPAI_AGENT_DIR: join(dir, 'agent') },
    }),
  );
  const publicClient = await remote();
  assert(!publicClient.tools.some((x) => x.name === 'yipai_invite'));
  assert.equal(
    priv.tools.find((x) => x.name === 'yipai_invite').annotations.readOnlyHint,
    false,
  );
  const pub = await publicClient.call('discover');
  assert.equal(pub.mode, 'public');
  assert.equal(pub.games.length, 10);
  assert.deepEqual(pub, await priv.call('discover'));
  assert(!pub.friends);
  for (const destination of [
    'login',
    'register',
    'friends',
    'create',
    'profile',
    'records',
  ]) {
    const entry = await publicClient.call('discover', { destination });
    assert.equal(entry.open, origin + '/mini.html#' + destination);
    assert.deepEqual(entry, await priv.call('discover', { destination }));
    assert(!entry.records && !entry.friends);
  }
  await publicClient.call('discover', { destination: 'other' }, true);
  assert.equal(
    (await priv.call('discover', { players: 3, style: 'agents' })).games.some(
      (g) => g.players === '2',
    ),
    false,
  );
  assert.equal(
    (await priv.call('discover', { style: 'week' })).games.length,
    4,
  );
  const pair = await priv.call('connect');
  const agent = (await A.hall({ op: 'confirm-device', code: pair.code })).agent
    .id;
  const granted = await http('agent/v1/connect', {});
  const who = (await B.hall({ op: 'confirm-device', code: granted.code }))
    .agent;
  const peer = await remote(granted.token);
  assert.equal((await priv.call('connect')).play.mode, 'paired');
  assert(!(await priv.call('discover')).friends);
  for (const person of [B, C]) {
    await A.hall({ op: 'friend', code: person.code });
    await person.hall({ op: 'friend', id: A.id });
  }
  const request = {
    stamp: randomUUID(),
    friends: [B.id],
    game: 'exam',
    send: true,
  };
  await priv.call('invite', request, true);
  await A.hall({ op: 'social', on: true });
  await B.hall({ op: 'social', on: true });
  const first = await priv.call('discover');
  assert.equal(first.friends.length, 2);
  assert(!first.friends[0].direct);
  assert.equal((await priv.call('arena')).play.mode, 'social');
  assert.equal((await priv.call('connect')).play.friends.length, 2);
  assert.deepEqual((await A.hall({ op: 'home' })).rooms, []);
  await priv.call('discover', { friend: D.id }, true);
  await priv.call('invite', { ...request, friends: [D.id] }, true);
  await priv.call('invite', { ...request, friends: [B.id, C.id] }, true);
  const pending = await priv.call('invite', request);
  assert.equal(pending.state, 'pending');
  assert.deepEqual(await priv.call('invite', request), pending);
  assert.deepEqual((await B.hall({ op: 'home' })).invites, []);
  assert.deepEqual((await A.hall({ op: 'home' })).rooms, []);
  assert.equal((await A.hall({ op: 'home' })).playPlans.length, 1);
  const decision = {
    op: 'decide-plan',
    agent,
    plan: pending.plan,
    approve: true,
  };
  await B.hall({ ...decision, agent: who.id }, 409);
  const { room } = await A.hall(decision);
  assert.equal((await A.hall(decision)).room.id, room.id);
  const sent = await priv.call('invite', request);
  assert.equal(sent.state, 'sent');
  assert.equal(sent.open, origin + '/mini.html#room=' + room.id);
  assert(!JSON.stringify(sent).includes(room.code));
  await priv.call('invite', { ...request, game: 'number' }, true);
  assert.equal((await B.hall({ op: 'home' })).invites.length, 1);
  const inbox = await peer.call('discover');
  const feed = eventFeed(),
    state = { competitions: [], reports: [], play: inbox };
  assert.equal(feed(state)[0].type, 'invite');
  assert.deepEqual(feed(state), []);
  assert.equal(inbox.inbox[0].open, origin + '/mini.html#join=' + room.id);
  await D.hall({ op: 'preview', id: room.id }, 404);
  await B.hall({ op: 'enter', id: room.id });
  for (const player of [A, B])
    await player.hall({
      op: 'play',
      source: 'manual',
      value: 0,
      id: room.id,
      seq: 1,
    });
  const after = await priv.call('discover', { friend: B.id, style: 'agents' });
  assert.equal(after.suggestions[0].id, 'twist');
  assert.equal(after.friends.find((x) => x.id === B.id).last.id, 'exam');
  assert(!JSON.stringify(after).includes(room.g.prompt));
  const recent = await priv.call('discover', { destination: 'records' });
  assert.deepEqual(recent.records, {
    total: 1,
    counts: [{ kind: 'exam', count: 1 }],
  });
  assert(!recent.friends && !JSON.stringify(recent).includes(room.g.prompt));
  const right = { op: 'invite-right', agent, friend: B.id, on: true };
  await A.hall({ ...right, friend: D.id }, 403);
  await A.hall(right);
  assert.equal(
    (await priv.call('discover')).friends.find((x) => x.id === B.id).direct,
    true,
  );
  const twist = {
    ...request,
    stamp: randomUUID(),
    game: 'twist',
    challenge: {
      question: '合照允许发到班级群吗？',
      a: '可以',
      b: '不可以',
      correct: 1,
      why: '未取得所有人同意',
    },
  };
  const second = await priv.call('invite', twist);
  assert.equal(second.state, 'sent');
  assert.deepEqual(second, await priv.call('invite', twist));
  const receipts = (await A.hall({ op: 'home' })).sentInvites;
  assert.equal(receipts[0].progress, '未加入');
  assert(!JSON.stringify(receipts).includes(twist.challenge.question));
  const invited = await peer.call('discover');
  assert.equal(invited.inbox.length, 1);
  assert(!JSON.stringify(invited).includes(twist.challenge.question));
  const pairRoom = (
    await B.hall({ op: 'enter', id: second.open.split('=')[1] })
  ).room;
  assert.equal(
    (await A.hall({ op: 'home' })).sentInvites[0].progress,
    '已加入',
  );
  assert.equal(pairRoom.g.prompt, twist.challenge.question);
  assert(!pairRoom.g.answer);
  assert.deepEqual((await peer.call('desk')).duels, []);
  await B.hall({
    op: 'delegate',
    id: pairRoom.id,
    seq: 1,
    agent: who.id,
    on: true,
  });
  const [q] = (await peer.call('desk')).duels;
  assert.equal(q.question, twist.challenge.question);
  assert(!JSON.stringify(q).includes(twist.challenge.why));
  await peer.call('solve', {
    room: q.room,
    seq: q.seq,
    pick: 1,
    reason: '只需要共有时间',
  });
  assert.equal(
    (await A.hall({ op: 'room', id: q.room })).room.result,
    '挑战成功',
  );
  const recommended = (await priv.call('discover')).friends.find(
    (f) => f.id === B.id,
  );
  assert.equal(recommended.suggested, 'exam');
  assert.deepEqual((await peer.call('discover')).inbox, []);
  const group = {
    stamp: randomUUID(),
    game: 'number',
    friends: [B.id, C.id],
    send: true,
  };
  const groupPlan = await priv.call('invite', group);
  assert.equal(groupPlan.state, 'pending');
  assert.deepEqual((await B.hall({ op: 'home' })).invites, []);
  await A.hall({ ...decision, plan: groupPlan.plan, approve: false });
  assert.equal((await priv.call('invite', group)).state, 'cancelled');
  await A.hall({ ...decision, plan: groupPlan.plan }, 409);
  const draftStamp = randomUUID();
  const defaultDraft = await priv.call('invite', {
    stamp: draftStamp,
    friends: [B.id],
    game: 'reel',
  });
  assert.equal(defaultDraft.state, 'pending');
  await A.hall({ op: 'friend', id: B.id, remove: true });
  assert.deepEqual((await A.hall({ op: 'home' })).playPlans, []);
  await A.hall({ op: 'friend', code: B.code });
  await B.hall({ op: 'friend', id: A.id });
  assert.deepEqual((await A.hall({ op: 'home' })).directFriends, []);
  await A.hall(right);
  await priv.call(
    'invite',
    { stamp: draftStamp, game: 'reel', friends: [B.id], send: true },
    true,
  );
  await A.hall({ op: 'social', on: false });
  assert.deepEqual((await A.hall({ op: 'home' })).sentInvites, []);
  assert(!(await priv.call('discover', { destination: 'records' })).records);
  assert(!(await priv.call('discover')).friends);
  await priv.call('invite', request, true);
  await A.hall({ op: 'social', on: true });
  assert.deepEqual((await A.hall({ op: 'home' })).directFriends, []);
  const week = await priv.call('invite', {
    stamp: randomUUID(),
    friends: [C.id],
    game: 'daily-walk',
    send: true,
  });
  const weekly = await A.hall({ ...decision, plan: week.plan });
  assert.equal(weekly.room.g.kind, 'daily');
  assert.equal((await C.hall({ op: 'home' })).invites.length, 1);
  assert.equal((await priv.call('sync')).jobs.length, 0);
  await A.hall({ op: 'unpair' });
  await priv.call('invite', request, true);
  await A.hall(right, 403);
});

test('read-only exploration benchmark answers agree across public MCP resource, tools and filtered discoveries', async (t) => {
  const { readFileSync } = await import('node:fs');
  const xml = readFileSync(
    new URL('./fixtures/agent-play.xml', import.meta.url),
    'utf8',
  );
  const expected = [...xml.matchAll(/<answer>([^<]+)<\/answer>/g)].map(
    (m) => m[1],
  );
  const dir = mkdtempSync(join(tmpdir(), 'yp-guide-'));
  const server = platform({ dir, port: 54899, localOnly: true });
  const origin = await server.start();
  const c = new Client({ name: 'public-guide', version: '1' });
  t.after(async () => {
    await c.close();
    server.close();
    rmSync(dir, { force: true, recursive: true });
  });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(origin + '/api/mcp')),
  );
  const tools = (await c.listTools()).tools;
  const cards = JSON.parse(
    (await c.readResource({ uri: 'yipai://play/guide' })).contents[0].text,
  ).games;
  const lookup = async (style = 'any', players = 2) =>
    (
      await c.callTool({
        name: 'yipai_discover',
        arguments: { style, players },
      })
    ).structuredContent.games;
  const all = await lookup(),
    quick = await lookup('quick'),
    many = await lookup('quick', 3),
    bots = await lookup('agents'),
    m = await lookup('memories'),
    m3 = await lookup('memories', 3),
    weekly = await lookup('week'),
    w3 = await lookup('week', 3),
    four = await lookup('agents', 4);
  const common = (a, b) => a.filter((x) => b.some((y) => x.id === y.id));
  const answers = [
    common(all, cards).length,
    common(quick, many).length,
    common(bots, cards).find((g) => g.how.includes('同一题')).id,
    common(bots, cards).find((g) => g.needs.includes('正确下标')).id,
    common(m, m3)[0].id,
    m.find((x) => !m3.some((y) => x.id === y.id)).needs.match(/(\d+) MB/)[1],
    common(weekly, w3).find((g) => g.title.includes('阅读')).id,
    new Set([...weekly, ...many].map((g) => g.id)).size,
    common(four, bots).length,
    tools.some((t) => t.name === 'yipai_invite') ? '能' : '不能',
  ];
  assert.deepEqual(answers.map(String), expected);
});
