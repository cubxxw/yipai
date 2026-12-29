import { acceptTestDecisions } from './test-consent.mjs';
// Explicit production check. Never read saved logins or accept an external recipient or clip.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
assert.deepEqual(process.argv.slice(2), ['--live']);
const origin = 'https://yipai.roamorrow.com';
const temp = mkdtempSync(join(tmpdir(), 'yp-live-test-'));
const people = [],
  clients = [],
  errors = [];
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const wait = (p, selector) => p.locator(selector).first().waitFor();
const click = (p, t) => p.getByText(t, { exact: true }).first().click();
const log = (s) => console.log(new Date().toISOString(), s);
const hash = (x) => createHash('sha256').update(x).digest('hex');
const remote = (token) =>
  new StreamableHTTPClientTransport(
    new URL(origin + '/api/mcp'),
    token
      ? { requestInit: { headers: { Authorization: 'Bearer ' + token } } }
      : {},
  );
async function mcp(transport) {
  const c = new Client({ name: 'yipai-release-check', version: '1' });
  clients.push(c);
  await c.connect(transport);
  assert(c.getInstructions().includes('yipai_discover'));
  const names = (await c.listTools()).tools.map((t) => t.name);
  const call = async (op, args = {}) => {
    const r = await c.callTool({ name: 'yipai_' + op, arguments: args });
    assert(!r.isError, 'MCP ' + op);
    return r.structuredContent || JSON.parse(r.content[0].text);
  };
  return { c, names, call };
}
async function fresh(width, name) {
  const p = await browser.newPage({
    viewport: { width, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  p.on('dialog', (d) => d.accept());
  await acceptTestDecisions(p);
  p.on('pageerror', (e) => errors.push(e.name));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status());
  });
  const res = await p.request.get(origin + '/api/hall');
  const state = await res.json();
  assert(
    res.ok() &&
      !state.agent &&
      !state.rooms.length &&
      !state.edges.length &&
      !state.invites.length,
  );
  const hall = async (data) => {
    const r = await p.request.post(origin + '/api/hall', {
      data,
      headers: { origin },
    });
    assert(r.ok(), data.op + ' ' + r.status());
    const s = await r.json();
    assert(s.me.id === state.me.id);
    return s;
  };
  const person = { p, hall, me: state.me };
  people.push(person);
  await hall({ op: 'profile', name, avatar: 1 });
  return person;
}
async function select(p, t) {
  await p.locator('video').evaluate((v, t) => {
    v.pause();
    v.currentTime = t;
  }, t);
  await p.waitForFunction((t) => {
    const v = document.querySelector('video');
    return !v.seeking && Math.abs(v.currentTime - t) < 0.1;
  }, t);
  await click(p, '选中当前这一秒');
}
async function cleanup() {
  const [A, B] = people;
  if (A) {
    for (const r of (await A.hall({ op: 'home' })).rooms)
      await A.hall({ op: 'leave', id: r.id });
    if (B && (await A.hall({ op: 'home' })).edges.some((e) => e.id === B.me.id))
      await A.hall({ op: 'friend', id: B.me.id, remove: true });
  }
  for (const x of people) {
    let s = await x.hall({ op: 'home' });
    if (s.social) await x.hall({ op: 'social', on: false });
    if (s.agent) await x.hall({ op: 'unpair' });
    s = await x.hall({ op: 'home' });
    assert(
      !s.agent &&
        !s.social &&
        !s.rooms.length &&
        !s.invites.length &&
        !s.edges.length &&
        !s.playPlans.length &&
        !s.directFriends.length,
    );
  }
  log(
    'Verified no open rooms, active invitations, friends or paired agents on test identities.',
  );
}
async function check() {
  const bytes = Buffer.from(
    await (await fetch(origin + '/yipai-mcp.tgz')).arrayBuffer(),
  );
  assert(hash(bytes) === hash(readFileSync('dist/yipai-mcp.tgz')));
  writeFileSync(join(temp, 'client.tgz'), bytes);
  execFileSync('tar', ['-xzf', 'client.tgz'], { cwd: temp });
  const cwd = join(temp, 'yipai-mcp');
  execFileSync(
    'npm',
    ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'],
    { cwd, stdio: 'pipe' },
  );
  const left = await mcp(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(cwd, 'mcp.mjs')],
      cwd,
      env: { YIPAI_URL: origin, YIPAI_AGENT_DIR: join(temp, 'cred') },
    }),
  );
  const pub = await mcp(remote());
  assert(
    !pub.names.includes('yipai_invite') && left.names.includes('yipai_invite'),
  );
  const list = await pub.call('discover');
  assert.deepEqual(list, await left.call('discover'));
  assert(list.mode === 'public' && list.games.length === 10 && !list.friends);
  const guide = await pub.c.readResource({ uri: 'yipai://play/guide' });
  assert.equal(JSON.parse(guide.contents[0].text).games.length, 10);
  log(
    'Verified downloaded client, public HTTP MCP, resource and 10 matching game links.',
  );
  const A = await fresh(390, '验收甲'),
    B = await fresh(320, '验收乙'),
    a = A.p,
    b = B.p;
  await a.goto(origin + '/');
  await wait(a, '[data-game="reel"]');
  for (const g of list.games) {
    assert(g.open.startsWith(origin + '/mini.html#play='));
    await a.goto(g.open);
    if (g.id === 'number') await wait(a, '.trial');
    else
      await a.locator('.suggestion .h1').filter({ hasText: g.title }).waitFor();
  }
  assert.equal((await A.hall({ op: 'home' })).rooms.length, 0);
  log('Public home and all 10 previews passed, no room created.');
  const connect = await left.call('connect');
  assert(
    !connect.connected &&
      connect.open.startsWith(origin + '/mini.html#connect='),
  );
  await a.goto(connect.open);
  await wait(a, '.handshake');
  await click(a, '确认连接');
  await wait(a, '.agent-idea');
  assert((await left.call('connect')).connected);
  const pair = await (
    await fetch(origin + '/api/agent/v1/connect', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    })
  ).json();
  await B.hall({ op: 'confirm-device', code: pair.code });
  const right = await mcp(remote(pair.token));
  assert(right.names.includes('yipai_invite'));
  await A.hall({ op: 'friend', code: B.me.code });
  await B.hall({ op: 'friend', id: A.me.id });
  assert(!(await left.call('discover')).friends);
  await click(a, '打开授权');
  await wait(a, '.agent-friends');
  await B.hall({ op: 'social', on: true });
  const { friends } = await left.call('discover');
  assert(
    friends.length === 1 && friends[0].id === B.me.id && !friends[0].direct,
  );
  log('Paired stdio + HTTP, verified pre-consent privacy and scoped access.');
  const ask = {
    game: 'twist',
    friends: [B.me.id],
    stamp: randomUUID(),
    send: true,
    challenge: {
      question: '邀请朋友参加野餐，要公开他们的完整日历吗？',
      a: '要',
      b: '只需分享共同空档',
      correct: 1,
      why: '只分享必要信息。',
    },
  };
  const plan = await left.call('invite', ask);
  assert.equal(plan.state, 'pending');
  assert.equal((await right.call('discover')).inbox.length, 0);
  await wait(a, '.plan-box');
  await click(a, '确认邀请');
  await wait(a, '.pair-pick');
  const receipt = await left.call('invite', ask);
  assert.equal(receipt.state, 'sent');
  const [inv] = (await right.call('discover')).inbox;
  assert(!JSON.stringify(inv).includes(ask.challenge.question));
  await b.goto(inv.open);
  await wait(b, '.preview');
  assert.equal(await b.getByText(ask.challenge.question).count(), 0);
  await b.locator('.preview .primary').click();
  await wait(b, '.duo-question');
  assert.equal((await right.call('desk')).duels.length, 0);
  const grant = async (p) => {
    await p.getByText(/让 .* 答这一题/).click();
    await p.getByText('撤回本局授权').waitFor();
  };
  await grant(b);
  const [task] = (await right.call('desk')).duels;
  assert(
    task.question === ask.challenge.question &&
      !JSON.stringify(task).includes(ask.challenge.why),
  );
  await right.call('solve', {
    room: task.room,
    seq: task.seq,
    pick: 1,
    reason: '询问共同空档即可',
  });
  await wait(a, '.finished');
  await wait(b, '.finished');
  assert.equal(
    (await A.hall({ op: 'room', id: task.room })).room.result,
    '挑战成功',
  );
  assert.equal(
    (await left.call('discover', { friend: B.me.id })).suggestions[0].id,
    'exam',
  );
  log(
    'Twist approval, private preview, per-round delegation, solve and next-game recommendation passed.',
  );
  await a.goto(plan.open);
  await click(a, '允许代邀');
  await a.getByText('撤销代邀', { exact: true }).waitFor();
  const req = {
    game: 'exam',
    friends: [B.me.id],
    stamp: randomUUID(),
    send: true,
  };
  const sent = await left.call('invite', req);
  assert.equal(sent.state, 'sent');
  assert.deepEqual(sent, await left.call('invite', req));
  assert.equal((await B.hall({ op: 'home' })).invites.length, 1);
  await click(a, '撤销代邀');
  await a.getByText('允许代邀', { exact: true }).waitFor();
  assert.equal(
    (await left.call('invite', { ...req, game: 'reel', stamp: randomUUID() }))
      .state,
    'pending',
  );
  await wait(a, '.plan-box');
  await click(a, '取消');
  await a.locator('.plan-box').waitFor({ state: 'detached' });
  const { inbox } = await right.call('discover');
  assert.equal(inbox.length, 1);
  log(
    'Direct invite, same-request replay, revoke, cancel and single delivery passed.',
  );
  await a.goto(sent.open);
  await b.goto(inbox[0].open);
  await b.locator('.preview .primary').click();
  for (const p of [a, b]) await grant(p);
  const [x] = (await left.call('desk')).duels;
  assert.deepEqual([x], (await right.call('desk')).duels);
  assert(x.title === '换机考' && x.labels.length === 4);
  const id = x.room;
  await left.call('solve', {
    room: id,
    seq: x.seq,
    pick: 0,
    reason: '验收甲的独立判断',
  });
  await wait(a, '.pair-pick');
  assert(
    !JSON.stringify((await B.hall({ op: 'room', id })).room).includes(
      '验收甲的独立判断',
    ),
  );
  await right.call('solve', {
    room: id,
    seq: x.seq,
    pick: 1,
    reason: '验收乙的独立判断',
  });
  for (const p of [a, b]) await wait(p, '.finished');
  const result = (await B.hall({ op: 'room', id })).room;
  assert(result.sealed && result.g.answer && result.rows.length === 2);
  log(
    'Exam: equal questions, hidden first response, two MCP submissions and reveal passed.',
  );
  await a.locator('.again .glass').click();
  await a.locator('[data-game="reel"]').click();
  await wait(b, '.film');
  const file = join(temp, 'synthetic.mp4');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=960x540:rate=24:duration=7',
    '-an',
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    file,
  ]);
  const chooser = a.waitForEvent('filechooser');
  await click(a, '选一段共同的视频');
  await (await chooser).setFiles(file);
  for (const p of [a, b]) {
    await wait(p, 'video');
    await p.waitForFunction(
      () => document.querySelector('video').readyState >= 2,
    );
  }
  const reel = (await B.hall({ op: 'room', id })).room;
  assert.equal(reel.g.kind, 'reel');
  const read = { op: 'download', id, seq: reel.seq, clip: reel.g.clip.id };
  const download = () =>
    b.request.post(origin + '/api/hall/clip', {
      headers: { origin },
      data: read,
    });
  const dl = await download();
  assert(dl.ok());
  assert(
    hash(Buffer.from((await dl.json()).data, 'base64')) ===
      hash(readFileSync(file)),
  );
  assert.equal((await left.call('desk')).duels.length, 0);
  await select(a, 2.3);
  await b.getByText(/1 \/ 2 已锁定/).waitFor();
  assert.equal((await B.hall({ op: 'room', id })).room.rows.length, 0);
  await select(b, 5.3);
  for (const p of [a, b]) await p.getByText('你们相差 3 秒').waitFor();
  await a.locator('[data-second="5"]').click();
  await a.waitForFunction(
    () => document.querySelector('video').currentTime === 5,
  );
  await click(a, '再选一段');
  await b.getByText(/等房主分享/).waitFor();
  assert.equal((await download()).status(), 409);
  assert.equal(await b.locator('video').count(), 0);
  assert.deepEqual(errors, []);
  log(
    'Reel: matched ' +
      readFileSync(file).length +
      ' bytes of synthetic video, locked seconds 2/5, gap 3s, playback and expiry passed.',
  );
}
function fail(e) {
  // Do not print request URLs, tool results, clipboard or cookies on failure.
  const line = String(e.stack).match(/release-play-check\.mjs:(\d+:\d+)/)?.[1];
  console.error('Check failed', e.name, line, 'browser errors', errors);
  process.exitCode = 1;
}
try {
  await check();
} catch (e) {
  fail(e);
} finally {
  try {
    await cleanup();
  } catch (e) {
    fail(e);
  }
  await Promise.allSettled(clients.map((c) => c.close()));
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
