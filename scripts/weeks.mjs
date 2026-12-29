// Browser plugin not available. Validate the real v1 endpoints with two separate Chrome profiles.
import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'yipai-week-ui-'));
let now = +new Date(2026, 11, 28, 15, 30);
const server = platform({ port: 54842, dir, now: () => now, localOnly: true });
const origin = await server.start(),
  browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
mkdirSync('shots', { recursive: true });
const act = (p, key) =>
  p
    .locator('[data-a="' + key + '"]')
    .first()
    .click();
async function snap(p, n) {
  await p.evaluate(() =>
    Promise.all(Array.from(document.images, (x) => x.decode())),
  );
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    n + ' overflows',
  );
  await p.screenshot({
    path: 'shots/week-' + n + '.png',
    animations: 'disabled',
    fullPage: true,
  });
}
async function post(op, data, token) {
  const r = await fetch(origin + '/api/agent/v1/' + op, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(data),
  });
  assert.equal(r.status, 200, op);
  return r.json();
}
async function player(name, avatar) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  page.setDefaultTimeout(9500);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  const boot = async () =>
    (await page.request.get(origin + '/api/boot')).json();
  const send = async (path, data) => {
    const response = await page.request.post(origin + '/api/' + path, {
      headers: { origin },
      data,
    });
    assert.equal(response.status(), 200, path);
    return response.json();
  };
  await boot();
  await send('profile', { name, avatar });
  const { code, token } = await post('connect', {});
  return { page, code, boot, send, agent: (op, b = {}) => post(op, b, token) };
}
try {
  const a = await player('小北', 2),
    b = await player('阿夏', 1);
  const p = a.page,
    q = b.page;
  await p.goto(origin + '/#/connect');
  await p.fill('#deviceCode', a.code);
  await act(p, 'confirm-device');
  await p.waitForURL('**/#/reports');
  await p.goto(origin + '/#/');
  await act(p, 'race-new:walk');
  assert.ok(await p.isChecked('#withAgent'));
  await snap(p, 'new');
  await act(p, 'race-share');
  const url = await p
    .locator('#popup[open] input[aria-label=邀请链接]')
    .inputValue();
  await act(p, 'close');
  const id = (await a.boot()).arena.live[0].id;
  await q.goto(url);
  await q.waitForSelector('[data-a^="race-join"]');
  await snap(q, 'join');
  await q.locator('.inlineConnect summary').click();
  await q.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
        readText: async () => window.copied,
      },
    }),
  );
  await act(q, 'setup-agent');
  assert.match(
    await q.evaluate(() => navigator.clipboard.readText()),
    /yipai_connect/,
  );
  await q.fill('#inlineCode', b.code);
  await act(q, 'race-join:' + id);
  await q.waitForSelector('.weekBar');
  await p.waitForSelector('.weekBar');
  const update = async (who, value) => {
    const job = (await who.agent('sync')).jobs.find((j) => j.id === id);
    const outcome = await who.agent('sync', {
      readings: [
        {
          id,
          kind: 'walk',
          unit: '分钟',
          day: job.days[0],
          asOf: new Date(now).toISOString(),
          value,
        },
      ],
    });
    assert.equal(outcome.outcomes[0].status, 'written');
  };
  await update(a, 37);
  await update(b, 31);
  await p
    .getByText(/领先 6 分钟/)
    .first()
    .waitFor();
  await snap(p, 'first');
  await act(p, 'race-note');
  await p.fill('#weekNote', '我下楼再走一圈');
  await act(p, 'race-say');
  await q.locator('.weekMessages').waitFor();
  for (const [day, x, y] of [
    [1, 23, 32],
    [2, 34, 30],
    [3, 36, 41],
    [4, 38, 26],
    [5, 38, 39],
    [6, 28, 42],
  ]) {
    now = +new Date(2026, 11, 28 + day, 19, 16);
    server.tick();
    await update(a, x);
    await update(b, y);
  }
  await p
    .getByText(/再走 15 分钟/)
    .first()
    .waitFor();
  await snap(p, 'chase');
  await p.setViewportSize({ width: 320, height: 568 });
  await snap(p, 'small');
  await p.setViewportSize({ width: 1280, height: 850 });
  await snap(p, 'wide');
  await p.setViewportSize({ width: 390, height: 844 });
  now += 15 * 60000;
  await update(a, 43);
  await q
    .getByText(/再走 2 分钟/)
    .first()
    .waitFor();
  await snap(q, 'flip');
  now = +new Date(2027, 0, 4, 8);
  server.tick();
  await p.waitForSelector('[data-a=race-renew]');
  await q.waitForSelector('[data-a=race-renew]');
  await snap(p, 'final');
  await act(p, 'race-renew');
  await p.waitForSelector('[data-a=race-undo]');
  await snap(p, 'choice');
  console.log('PASS opening week, overtake, final and first private choice');
  await q.reload();
  await q.waitForSelector('[data-a=race-renew]');
  assert.equal(await q.locator('[data-a=race-undo]').count(), 0);
  await act(q, 'race-renew');
  await q.getByText(/第 1 \/ 7 天/).waitFor();
  await p.getByText('新一周已经开赛，去看看').click();
  await p.getByText(/第 1 \/ 7 天/).waitFor();
  assert.equal((await a.agent('sync')).jobs.length, 1);
  assert.equal((await b.agent('sync')).jobs.length, 1);
  assert.equal(await p.locator('.weekMessages').count(), 0);
  await snap(p, 'again');
  await act(p, 'race-copygame');
  await act(p, 'race-share');
  const second = await p
    .locator('#popup[open] input[aria-label=邀请链接]')
    .inputValue();
  assert.notEqual(url, second);
  const clean = (await a.boot()).arena.live[0];
  assert.equal(clean.count, 1);
  assert.notEqual(clean.id, id);
  await p.goto(origin + '/#/archive');
  await p.locator('main a[href="/mini.html#records"]').waitFor();
  await p.locator('.previousWeeks summary').click();
  await p.locator('.previousWeeks a').first().click();
  await p.locator('a[href="#/archive"]').click();
  await p.locator('.previousWeeks summary').waitFor();
  await p.locator('main a[href="/mini.html#records"]').click();
  await p.locator('[data-path="weeks"]').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS first connection + inline pairing, two live agents, 7 days, overtake, note, private rematch, clean challenge.',
  );
} catch (error) {
  console.error(error.message, errors);
  throw error;
} finally {
  server.close();
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
