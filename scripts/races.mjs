import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'yipai-multiplayer-'));
let now = new Date(2026, 10, 8, 17, 12);
const server = platform({ port: 54823, dir, localOnly: true, now: () => +now });
const url = await server.start(),
  browser = await chromium.launch({ channel: 'chrome' });
mkdirSync('shots', { recursive: true });
const pages = [],
  errors = [];
async function api(p, route, data) {
  const res = data
    ? await p.request.post(url + '/api/' + route, {
        headers: { origin: url },
        data,
      })
    : await p.request.get(url + '/api/' + route);
  assert.equal(res.status(), 200, route);
  return res.json();
}
async function raceHome(p) {
  const logo = p.locator('.logo');
  const hall = (await logo.getAttribute('href')) === '/mini.html';
  await logo.click();
  if (hall) {
    await p.locator('.navitem[data-to=profile]').click();
    await p.getByText('对局记录', { exact: true }).click();
    await p.locator('[data-path=weeks]').click();
    await p.getByText('进入比赛大厅', { exact: true }).click();
  }
}
async function player(name, n) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  pages.push(p);
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  await p.goto(url + '/#/');
  await p.waitForSelector('.sports');
  await api(p, 'profile', { name, avatar: n });
  p.person = (await api(p, 'boot')).me;
  return p;
}
const act = (p, k) =>
  p
    .locator('[data-a="' + k + '"]')
    .first()
    .click();
const snap = async (p, k) => {
  await p.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    k + ' overflows',
  );
  await p.screenshot({
    path: 'shots/race-' + k + '.png',
    animations: 'disabled',
  });
};
const log = async (p, val) => {
  await p.locator('[data-a^="race-log:"]').first().click();
  await p.locator('#daily').fill(String(val));
  await p.locator('[data-a^="race-submit:"]').click();
  await p.locator('dialog').waitFor({ state: 'hidden' });
  await p
    .locator('.board')
    .first()
    .getByText(val + ' 分钟')
    .waitFor();
};
try {
  const a = await player('小北', 0),
    b = await player('阿夏', 1),
    c = await player('山雀', 2);
  await snap(a, 'mobile');
  for (const [width, height] of [
    [1360, 940],
    [320, 568],
    [741, 975],
    [390, 844],
  ]) {
    await a.setViewportSize({ width, height });
    await snap(a, String(width));
  }
  await a.locator('.demoLink').click();
  await a.locator('#demoNext').click();
  await a.getByText(/你暂列第一，领先 1 分钟/).waitFor();
  await a.locator('#demoNext').click();
  await a.getByText(/你赢了，领先 1 分钟/).waitFor();
  await snap(a, 'demo');
  assert.equal((await api(a, 'boot')).arena.live.length, 0);
  await raceHome(a);
  await a.waitForSelector('.sports');
  await api(a, 'friend', { id: b.person.id });
  await api(b, 'friend', { id: a.person.id });
  await a.reload();
  await act(a, 'race-new:walk');
  await a.locator('[name=friends]').check();
  await act(a, 'race-send');
  await a.waitForSelector('[data-a=race-invite]');
  await snap(a, 'waiting');
  await b.waitForSelector('.raceInvite');
  await b.locator('[data-a^="race-review:"]').click();
  await b.locator('[data-a^="race-join:"]').click();
  await b.waitForSelector('.board');
  await a.waitForSelector('.board');
  await act(a, 'race-invite');
  await act(a, 'race-share');
  const invite = await a
    .locator('#popup[open] input[aria-label=邀请链接]')
    .inputValue();
  await act(a, 'close');
  await c.goto(invite);
  await c.waitForSelector('[data-a^="race-join:"]');
  await snap(c, 'join');
  await c.locator('[data-a^="race-join:"]').click();
  await c.waitForSelector('.board');
  await log(a, 42);
  await log(b, 55);
  await log(c, 39);
  await a.locator('.board').first().getByText('55 分钟').waitFor();
  await snap(a, 'three');
  await act(a, 'race-plan');
  await snap(a, 'plan');
  await a.locator('#progressAt').fill('18:30');
  await act(a, 'race-save');
  await a.getByText(/18:30 今日进度/).waitFor();
  now = new Date(2026, 10, 8, 18, 31);
  server.tick();
  now = new Date(2026, 10, 9, 8, 5);
  server.tick();
  // Each independent browser must observe the simulated date change before entering today's value.
  await Promise.all(
    [a, b, c].map((p) => p.waitForSelector('[data-a="race-log:2026-11-09"]')),
  );
  await snap(a, 'next');
  await a.locator('.past summary').first().click();
  await a.locator('.past button').first().click();
  await a.fill('#daily', '65');
  await a.locator('[data-a^="race-submit:"]').click();
  await a
    .locator('.past summary')
    .first()
    .getByText(/你赢了/)
    .waitFor();
  await log(a, 28);
  await log(c, 42);
  await log(b, 33);
  await a.locator('.raceBanner h1').getByText(/第 3/).waitFor();
  await snap(a, 'ranking');
  await a.locator('a[href="#/reports"]').first().click();
  await a.getByText(/已更正/).waitFor();
  await snap(a, 'reports');
  await a.locator('main a[href="/mini.html#profile"]').waitFor();
  assert(!(await a.locator('main').innerText()).includes('Asia/Shanghai'));
  await a.locator('main a[href^="#/race/"]').first().click();
  await act(a, 'race-plan');
  await a.locator('#progressAt').fill('18:25');
  let locked = false;
  await a.route('**/api/race/plans', async (route) => {
    locked =
      (await a.locator('#progressAt').isDisabled()) &&
      (await a.locator('#progressOn').isDisabled());
    await route.continue();
  });
  await act(a, 'race-save');
  await a.getByText('战报时间已保存', { exact: true }).waitFor();
  assert(locked, 'the schedule must be locked until the write finishes');
  await a.getByText(/18:25 今日进度/).waitFor();
  await a
    .locator('a[href="#/reports"]')
    .filter({ hasText: '我的战报' })
    .click();
  await a.getByText(/已更正/).waitFor();
  await raceHome(a);
  await a.locator('.activeRace').waitFor();
  await snap(a, 'active');
  await a.locator('[data-a="race-new:custom"]').click();
  await a.fill('#contestTitle', '每天跳绳');
  await a.fill('#contestUnit', '次');
  await snap(a, 'create');
  await act(a, 'race-custom');
  await act(a, 'race-share');
  await a.locator('input[aria-label=邀请链接]').waitFor({ state: 'attached' });
  assert.match(await a.locator('.raceBanner').innerText(), /每天跳绳/);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: three accounts, friend + link, 4 screen sizes, standings, automatic reports, correction and custom game',
  );
} catch (e) {
  for (const p of pages)
    console.log((await p.locator('body').innerText()).slice(0, 170));
  console.log(errors);
  throw e;
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
