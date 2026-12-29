import { acceptTestDecisions } from './test-consent.mjs';
// UI + actual stdio MCP + local database, with an isolated agent directory.
// No real recipients, live health data, external chat or persistent schedule.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { platform } from '../server.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = mkdtempSync(join(tmpdir(), 'relay-check-'));
let now = new Date(2026, 11, 28, 19, 30).getTime();
const server = platform({
  port: 54893,
  localOnly: true,
  dir: root,
  now: () => now,
});
const url = await server.start();
const client = new Client({ name: 'yipai-relay-check', version: '1.0.0' });
const bridge = new StdioClientTransport({
  command: process.execPath,
  args: [resolve('mcp.mjs')],
  env: { PATH: process.env.PATH, YIPAI_URL: url, YIPAI_AGENT_DIR: root },
});
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const a = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const b = await browser.newPage();
const out = process.env.YIPAI_RELAY_SHOTS || 'shots/relay';
mkdirSync(out, { recursive: true });
a.setDefaultTimeout(16000);
a.on('dialog', (d) => d.accept());
await acceptTestDecisions(a);
const errors = [];
a.on('pageerror', (e) => errors.push(e.message));
const screen = async (name) => {
  assert.equal(
    await a
      .locator('.code,[data-field=pin],.login-number,.backup-value')
      .count(),
    0,
  );
  assert(
    await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await a.evaluate(async () => {
    await Promise.all(
      [...document.images].map((i) => i.decode().catch(() => {})),
    );
  });
  await a.screenshot({
    path: join(out, name + '.png'),
    fullPage: true,
    animations: 'disabled',
  });
};
async function api(p, path, data) {
  const r = await p.request.post(url + '/api/' + path, {
    headers: { origin: url },
    data,
  });
  if (!r.ok()) throw Error(path + ' ' + (await r.json()).error);
  return r.json();
}
async function call(action, args = {}, denied = false) {
  const reply = await client.callTool({
    name: 'yipai_' + action,
    arguments: args,
  });
  if (denied) {
    assert.ok(reply.isError, action + ' should require authority');
    return;
  }
  if (reply.isError) throw Error(action + ' ' + reply.content[0].text);
  const data = JSON.parse(reply.content[0].text);
  if (action === 'sync') assert.deepEqual(reply.structuredContent, data);
  return data;
}
const tap = (s) => a.locator(s).first().click();
const text = (t) => a.getByText(t, { exact: true }).first();
const status = async (t) => text(t).waitFor();
try {
  await client.connect(bridge);
  const list = (await client.listTools()).tools;
  assert(
    ['sync', 'ack', 'schedule', 'connect'].every((action) =>
      list.some((t) => t.name === 'yipai_' + action),
    ),
  );
  for (const p of [a, b]) await p.request.get(url + '/api/hall');
  await api(a, 'profile', { name: '阿夏', avatar: 1 });
  await api(b, 'profile', { name: '小北', avatar: 2 });
  const { id } = await api(a, 'race/create', {
    kind: 'walk',
    stamp: 'relay-walk',
  });
  const { access } = await api(a, 'race/link', { id });
  await api(b, 'race/join', { id, access });
  const day = '2026-12-28';
  await api(b, 'race/record', { id, day, value: 42 });
  const { code } = await call('connect');
  await call('arena', {}, true);
  await a.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.sentTask = text;
        },
      },
    }),
  );
  await a.goto(url + '/mini.html');
  await tap('.line[data-id]');
  await tap('.relay-entry');
  await screen('sample');
  await text('复制虚构示例给助手').click();
  const demo = await a.evaluate(() => window.sentTask);
  assert.match(demo, /虚构示例/);
  assert.match(demo, /不要链接、排程/);
  assert(![id, access, code, '阿夏', url].some((v) => demo.includes(v)));
  await text('连接个人 Agent').click();
  await text('已有连接码').click();
  await a.locator('[data-field=pin]').fill(code);
  await text('确认连接').click();

  await status('授权只读战报');
  await screen('consent');
  assert.equal((await call('sync')).jobs.length, 0);
  await call('standings', { id }, true);
  await call(
    'schedule',
    { id, kind: 'progress', enabled: true, atTime: '12:00' },
    true,
  );
  await text('授权只读战报').click();
  await status('复制任务给助手');
  console.log('PASS pair, grant required, no unapproved standings or schedule');
  const sync = (readings = []) => call('sync', { ids: [id], readings });
  const sample = {
    id,
    day,
    kind: 'walk',
    unit: '分钟',
    value: 28,
    asOf: new Date(now).toISOString(),
  };
  const limited = await sync([sample]);
  assert.equal(limited.jobs[0].readOnly, true);
  assert.deepEqual(limited.jobs[0].days, []);
  assert.equal(limited.outcomes[0].status, 'rejected');
  await call('log', { id, day, value: 28 }, true);
  await call(
    'schedule',
    { id, kind: 'progress', enabled: true, atTime: '12:00' },
    true,
  );
  await text('复制任务给助手').click();
  const prompt = await a.evaluate(() => window.sentTask);
  assert(
    prompt.includes(id) &&
      prompt.includes(limited.me) &&
      prompt.includes('本机联调') &&
      prompt.includes('card.fallback') &&
      prompt.includes('只读战报') &&
      !prompt.includes('Muse') &&
      !prompt.includes(code) &&
      !prompt.includes(access),
  );
  await text('允许代记与调时').click();
  await status('改为只读');
  console.log(
    'PASS read-only, scoped clipboard handoff, explicit permission upgrade',
  );
  const initial = await sync([sample, { ...sample, unit: '小时' }]);
  assert.deepEqual(
    initial.outcomes.map((o) => o.status),
    ['written', 'rejected'],
  );
  assert.match(initial.jobs[0].score.hint, /15 分钟/);
  assert.equal((await call('sync', { ids: [] })).jobs.length, 0);
  await a
    .getByText(/再走 15 分钟/)
    .first()
    .waitFor();
  const zone = initial.clock.zone;
  assert.ok(zone);
  await a
    .locator('.heading')
    .getByText(zone === 'Asia/Shanghai' ? '北京时间' : zone, { exact: true })
    .waitFor();
  for (const width of [320, 390]) {
    await a.setViewportSize({ width, height: 844 });
    const fields = await a
      .locator('.plan-rows input[type=time]')
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().width),
      );
    assert(
      fields.length && fields.every((w) => w >= (width === 320 ? 136 : 148)),
      JSON.stringify(fields),
    );
    await screen('time-' + width);
  }
  await a.locator('[data-field=progressAt]').fill('20:15');
  let locked = false;
  const checkSaving = async (route) => {
    if (route.request().postDataJSON()?.op === 'plans') {
      locked =
        (await a.locator('[data-field=progressAt]').isDisabled()) &&
        (await a.locator('.plan-toggle').first().isDisabled());
    }
    await route.continue();
  };
  await a.route('**/api/hall', checkSaving);
  await text('保存战报时间').click();
  await a.getByText('战报时间已保存', { exact: true }).waitFor();
  await a.unroute('**/api/hall', checkSaving);
  assert(locked, 'the schedule must be locked until the write finishes');
  assert(await a.locator('[data-field=progressAt]').isEnabled());
  await a.getByText(/20:15/).first().waitFor();
  await screen('schedule');
  assert.equal(
    (await sync()).jobs[0].plans.find((p) => p.kind === 'progress').atTime,
    '20:15',
  );
  now = new Date(2026, 11, 28, 20, 14).getTime();
  server.tick();
  assert.equal((await sync()).deliveries.length, 0);
  now += 60000;
  server.tick();
  const dispatch = (await sync()).deliveries[0];
  assert.match(dispatch.card.hint, /15 分钟/);
  assert.equal(dispatch.card.url, url + '/#/race/' + id);
  assert.equal(dispatch.card.status, 'live');
  assert.equal((await sync()).deliveries[0].key, dispatch.key);
  await a
    .getByText(/待回执 1 份/)
    .first()
    .waitFor();
  await text('改为只读').click();
  await status('允许代记与调时');
  assert.equal((await sync()).deliveries[0].key, dispatch.key);
  await call(
    'brief',
    { report: dispatch.id, version: dispatch.version, note: '点评测试' },
    true,
  );
  await call('log', { id, day, value: 35, revision: 1 }, true);
  await screen('waiting');
  const open = await browser.newPage({
    storageState: await a.context().storageState(),
  });
  await open.goto(dispatch.card.url);
  await open
    .getByText(/每日散步/)
    .first()
    .waitFor();
  await open.close();
  assert.deepEqual(
    (await call('ack', { keys: [dispatch.key, dispatch.key] })).accepted,
    [dispatch.key],
  );
  assert.deepEqual((await call('ack', { keys: [dispatch.key] })).accepted, []);
  assert.equal((await sync()).deliveries.length, 0);
  await status('已有回执');
  await screen('acked');
  await text('看最近战报').click();
  await status('你已记录 28 分钟');
  await screen('snapshot');
  await text('回到排名').click();
  console.log(
    'PASS real MCP structured card, due boundary, private deep link, repeat and receipt',
  );
  await a.setViewportSize({ width: 320, height: 568 });
  await tap('[data-kind=progress]');
  await text('保存战报时间').click();
  await status('已关闭');
  assert.deepEqual(
    (await sync()).jobs[0].plans.map((p) => p.kind),
    ['result'],
  );
  await screen('results-only');
  now = new Date(2026, 11, 29, 8, 1).getTime();
  server.tick();
  const final = (await sync()).deliveries.find((d) => d.kind === 'result');
  assert.equal(final.card.status, 'settled');
  await api(b, 'race/record', { id, day, value: 23, revision: 1 });
  const fixed = (await sync()).deliveries[0];
  assert.match(fixed.card.label, /更正/);
  assert.match(fixed.card.headline, /你赢了/);
  await a.setViewportSize({ width: 390, height: 844 });
  await text('看最近战报').click();
  await status('你赢了，领先 5 分钟');
  await screen('corrected');
  assert.deepEqual((await call('ack', { keys: [final.key] })).accepted, []);
  await text('停止本场跟赛').click();
  await status('授权只读战报');
  const revoked = await sync([sample]);
  assert.deepEqual(
    [revoked.jobs, revoked.deliveries, revoked.outcomes[0].status],
    [[], [], 'rejected'],
  );
  assert.deepEqual((await call('ack', { keys: [fixed.key] })).accepted, []);
  const { id: missing } = await api(a, 'race/create', {
    kind: 'walk',
    stamp: 'missing',
  });
  const link = await api(a, 'race/link', { id: missing });
  await api(b, 'race/join', { id: missing, access: link.access });
  await api(a, 'race/track', { id: missing, on: true, readOnly: true });
  await api(a, 'race/record', { id: missing, day: '2026-12-29', value: 28 });
  now = new Date(2026, 11, 30, 8, 1).getTime();
  server.tick();
  const all = await call('sync', { ids: [missing] });
  const hold = all.deliveries.find((d) => d.kind === 'result');
  assert.equal(hold.card.status, 'missing');
  assert.match(hold.card.headline, /等小北补记，胜负待定/);
  assert.equal(hold.card.hint, '');
  assert.deepEqual((await sync()).deliveries, []);
  const cards = [dispatch, hold, final, fixed].map(
    ({ card: { path, url, ...rest } }) => rest,
  );
  writeFileSync(join(out, 'cards.json'), JSON.stringify(cards, null, 2));
  const definition = (await call('templates')).find((g) => g.kind === 'clock');
  const draft = await call('draft', { definition });
  assert.equal(draft.open, url + '/#/edit/' + draft.id);
  await a.goto(draft.open);
  // The editor opens directly on hosts without a local composer.
  await a.locator('#title,[data-a=manual]').first().waitFor();
  if (await a.locator('[data-a=manual]').count()) {
    await status('试玩草稿');
    await text('自己改规则').click();
  }
  await status('编辑玩法');
  assert.equal(await a.locator('#title').inputValue(), definition.title);
  await b.goto(draft.open);
  await b.getByText('找不到你的草稿').waitFor();
  assert.equal(await b.locator('.studio').count(), 0);
  console.log('PASS Agent draft opens for the author only');
  assert.deepEqual(errors, []);
  console.log(
    'PASS results only, correction, stale receipt, revocation and denied writes',
  );
} finally {
  await client.close();
  await browser.close();
  server.close();
  rmSync(root, { recursive: true, force: true });
}
