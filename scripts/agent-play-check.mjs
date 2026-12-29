import { acceptTestDecisions } from './test-consent.mjs';
// Local, isolated friends only. No messaging services and no private Agent configuration.
import { chromium } from 'playwright-core';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { platform } from '../server.mjs';
const dir = mkdtempSync(join(tmpdir(), 'agent-picks-'));
const out = process.env.YIPAI_PLAY_SHOTS || 'shots/agent-play';
mkdirSync(out, { recursive: true });
const server = platform({ dir, port: 54898, localOnly: true });
const origin = await server.start(),
  base = origin + '/mini.html';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const clients = [],
  errors = [];
const click = (p, text) => p.getByText(text, { exact: true }).first().click();
const wait = (p, selector) => p.locator(selector).first().waitFor();
async function snap(p, name, fullPage = true) {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name,
  );
  assert.equal(await p.locator('.code,[data-field=pin]').count(), 0);
  await p.screenshot({
    path: join(out, name + '.png'),
    animations: 'disabled',
    fullPage,
  });
}
async function setup(name, width) {
  const p = await browser.newPage({
    viewport: { width, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  p.setDefaultTimeout(10500);
  p.on('dialog', (d) => d.accept());
  await acceptTestDecisions(p);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]);
  });
  await p.goto(base);
  await wait(p, '.game');
  async function hall(b) {
    const r = await p.request.post(origin + '/api/hall', {
      headers: { origin },
      data: b,
    });
    assert.equal(r.status(), 200);
    return r.json();
  }
  const { me } = await hall({ op: 'profile', name, avatar: 1 });
  const res = await fetch(origin + '/api/agent/v1/connect', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const { code, token } = await res.json();
  await hall({ op: 'confirm-device', code });
  const c = new Client({ name: 'ai-play', version: '1' });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(origin + '/api/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + token } },
    }),
  );
  clients.push(c);
  const call = async (op, args = {}) => {
    const result = await c.callTool({ name: 'yipai_' + op, arguments: args });
    assert(!result.isError, result.isError ? result.content[0].text : '');
    return result.structuredContent;
  };
  return { p, me, hall, call };
}
try {
  // A chat assistant can read the public game list before any tool is installed.
  const visitor = await browser.newPage({
    viewport: { width: 320, height: 660 },
    isMobile: true,
    hasTouch: true,
  });
  await visitor.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value) => {
          window.handoff = value;
        },
      },
    });
  });
  await visitor.goto(base + '#connect');
  await click(visitor, '复制接入指令');
  await wait(visitor, '.agent-idea');
  await visitor.getByText('再次复制', { exact: true }).waitFor();
  const handoff = await visitor.evaluate(() => window.handoff);
  assert(!/#connect=|#invite=|Bearer |#join=/.test(handoff));
  const catalogUrl = handoff
    .split('\n')
    .find((s) => s.startsWith(origin + '/api/pa/games?'));
  assert(catalogUrl);
  const catalog = await (await visitor.request.get(catalogUrl)).json();
  assert.equal(catalog.mode, 'public');
  assert.equal(catalog.games.length, 10);
  assert(!catalog.friends);
  await visitor.locator('output').waitFor({ state: 'hidden' });
  await snap(visitor, '00-connect');
  await visitor.close();
  const a = await setup('小北', 390),
    b = await setup('阿澄', 320);
  await a.hall({ op: 'friend', code: b.me.code });
  await b.hall({ op: 'friend', id: a.me.id });
  const discovery = await a.call('discover');
  for (const g of discovery.games) {
    await a.p.goto(g.open);
    if (g.id === 'number') await wait(a.p, '.trial');
    else {
      await wait(a.p, '.suggestion');
      await a.p
        .locator('.suggestion .h1')
        .filter({ hasText: g.title })
        .waitFor();
      if (g.id === 'exam') await snap(a.p, '01-recommendation');
    }
    assert.equal((await a.hall({ op: 'home' })).rooms.length, 0);
  }
  await a.p.goto(discovery.setup);
  await click(a.p, '打开授权');
  await wait(a.p, '.agent-friends');
  await b.hall({ op: 'social', on: true });
  const friends = (await a.call('discover')).friends;
  assert.equal(friends.length, 1);
  const ask = {
    game: 'twist',
    friends: [friends[0].id],
    stamp: randomUUID(),
    send: true,
    challenge: {
      question: '要同时约上三个人，是否必须把所有人的日历发到群里？',
      a: '是',
      b: '只分享共同空档',
      correct: 1,
      why: '只需知道大家都有空的时间。',
    },
  };
  const proposal = await a.call('invite', ask);
  assert.equal(proposal.state, 'pending');
  assert.equal((await b.call('discover')).inbox.length, 0);
  await wait(a.p, '.plan-box');
  await snap(a.p, '02-approval');
  await a.p.setViewportSize({ width: 320, height: 730 });
  const actions = a.p.locator('.plan-box .plan-actions');
  assert.equal(await actions.count(), 1);
  await actions.waitFor({ state: 'visible' });
  assert(
    await actions.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return (
        r.top >= 0 &&
        r.bottom <= innerHeight &&
        r.right <= innerWidth &&
        r.left >= 0
      );
    }),
    'Both invitation choices should fit on the narrow screen without scrolling',
  );
  await snap(a.p, '03-small', false);
  await click(a.p, '确认邀请');
  await wait(a.p, '.pair-pick');
  const inbox = (await b.call('discover')).inbox[0];
  await b.p.goto(inbox.open);
  await wait(b.p, '.preview');
  assert(!(await b.p.getByText(ask.challenge.question).count()));
  await snap(b.p, '04-inbox');
  await b.p.locator('.preview .primary').click();
  await wait(b.p, '.duo-question');
  await click(b.p, '录入 Agent 的回答');
  await b.p.locator('.manual-options [data-value="1"]').click();
  await wait(a.p, '.finished');
  const next = await a.call('discover', { friend: b.me.id });
  assert.equal(next.suggestions[0].id, 'exam');
  await a.p.goto(proposal.open);
  await click(a.p, '允许代邀');
  await a.p.getByText('撤销代邀', { exact: true }).waitFor();
  await snap(a.p, '05-direct');
  const req = {
    game: 'exam',
    friends: [b.me.id],
    stamp: randomUUID(),
    send: true,
  };
  const receipt = await a.call('invite', req);
  assert.equal(receipt.state, 'sent');
  assert.deepEqual(receipt, await a.call('invite', req));
  assert.equal((await b.hall({ op: 'home' })).invites.length, 1);
  await a.p.locator('.sent-toggle').click();
  await a.p
    .locator('.sent-invite')
    .filter({ hasText: '未加入' })
    .first()
    .waitFor();
  await snap(a.p, '06-receipts');
  await click(a.p, '撤销代邀');
  await a.p.getByText('允许代邀', { exact: true }).waitFor();
  const final = await a.call('invite', {
    ...req,
    game: 'reel',
    stamp: randomUUID(),
  });
  assert.equal(final.state, 'pending');
  await wait(a.p, '.plan-box');
  await click(a.p, '取消');
  await a.p.locator('.plan-box').waitFor({ state: 'detached' });
  assert.equal((await b.hall({ op: 'home' })).invites.length, 1);
  assert.deepEqual(errors, []);
  console.log(
    'PASS 10 side-effect-free recommendations, preview and approval at 320/390, receive, play, suggest next, direct, revoke and cancel.',
  );
} finally {
  for (const c of clients) await c.close();
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
