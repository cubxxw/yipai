import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'party-browser-'));
const server = platform({ port: 54867, dir, localOnly: true });
const base = (await server.start()) + '/mini.html';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const errors = [],
  out = process.env.YIPAI_HALL_SHOTS || 'shots/hall';
mkdirSync(out, { recursive: true });
async function client(w, h) {
  const p = await browser.newPage({
    viewport: { width: w, height: h },
    hasTouch: w < 820,
    isMobile: w < 820,
  });
  p.setDefaultTimeout(10500);
  p.on('pageerror', (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]);
  });
  return p;
}
const tap = (p, s) => p.locator(s).first().click();
const wait = (p, s) => p.locator(s).first().waitFor();
async function checkLayout(p, width, height) {
  await p.setViewportSize({ width, height });
  const layout = await p.evaluate(() => {
    const rows = (selector) =>
      new Set(
        Array.from(document.querySelectorAll(selector), (n) => n.offsetTop),
      ).size;
    return {
      games: rows('.game'),
      sports: rows('.sport'),
      clipped: [
        ...document.querySelectorAll('.game,.sport,.actions,.heading'),
      ].some((n) => n.scrollWidth > n.clientWidth + 1),
      squeezed: [
        ...document.querySelectorAll('.game .name,.sport .front'),
      ].some(
        (n) => n.offsetHeight > parseFloat(getComputedStyle(n).lineHeight) + 1,
      ),
    };
  });
  assert.deepEqual(
    layout,
    {
      games: 2,
      sports: width >= 820 ? 1 : 2,
      clipped: false,
      squeezed: false,
    },
    'game layout at ' + width,
  );
}
async function snap(p, n) {
  await p.evaluate(async () => {
    await Promise.all(
      [...document.querySelectorAll('wx-image')].map(async (n) => {
        const img = new Image();
        img.src = n.style.backgroundImage.split('"')[1];
        await img.decode();
      }),
    );
  });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    n,
  );
  assert.deepEqual(errors, []);
  // Never persist an active invitation or a friend code.
  await p.screenshot({
    animations: 'disabled',
    path: join(out, n + '.png'),
    fullPage: true,
    mask: [p.locator('.code,.friends .sub')],
  });
}
try {
  const a = await client(390, 844),
    b = await client(375, 667),
    c = await client(320, 568);
  await a.goto(base);
  await wait(a, '.game');
  for (const [w, h] of [
    [320, 568],
    [430, 932],
    [768, 1024],
    [390, 844],
  ]) {
    await checkLayout(a, w, h);
    const actions = await a.locator('.actions').boundingBox();
    assert.ok(actions.y + actions.height <= h);
  }
  await snap(a, 'home');
  const desktop = await client(1366, 900);
  await desktop.goto(base);
  await wait(desktop, '.game');
  await checkLayout(desktop, 1366, 900);
  await snap(desktop, 'desktop');
  await tap(desktop, '.intro .primary');
  await wait(desktop, '.code');
  await checkLayout(desktop, 820, 800);
  await checkLayout(desktop, 1366, 900);
  await desktop.close();
  await tap(a, '.intro .primary');
  await wait(a, '.code');
  const invite =
    base +
    '#invite=' +
    (await a.locator('.code').innerText()).replace(/\s/g, '');
  await snap(a, 'room');
  for (const [p, name] of [
    [b, '小北'],
    [c, '阿川'],
  ]) {
    await p.goto(invite);
    await p.fill('[data-field="name"]', name);
    if (p === b) await snap(p, 'preview');
    await tap(p, '.blank .primary');
    await wait(p, '.team');
  }
  await a.getByText('3 人 · 管理').waitFor();
  await tap(a, '[data-game="clock"]');
  for (const p of [a, b, c]) await wait(p, '.timing');
  await snap(b, 'clock');
  await Promise.all(
    [a, b, c].map(async (p, i) => {
      await tap(p, '.timing');
      await p.waitForTimeout(3100 - i * 440);
      await tap(p, '.timing');
      await wait(p, '.place');
    }),
  );
  await wait(a, '.again');
  await c.locator('.place').nth(2).waitFor();
  await snap(c, 'rank-small');
  await snap(a, 'rank');
  await tap(a, '.again .glass');
  await tap(a, '[data-game="custom"]');
  for (const [f, t] of [
    ['question', '下一站，去哪里？'],
    ['a', '看海'],
    ['b', '爬山'],
  ])
    await a.fill('[data-field="' + f + '"]', t);
  // A room can reopen while its host is still entering a custom question.
  const conflict = async (route) => {
    if (route.request().postDataJSON()?.op === 'next')
      return route.fulfill({
        status: 409,
        json: { error: '这局还在进行，请先回房间' },
      });
    return route.continue();
  };
  await a.route('**/api/hall', conflict);
  await tap(a, '.custom .primary');
  await a.getByText('另开一间房？').waitFor();
  await tap(a, 'dialog [value=no]');
  await a.unroute('**/api/hall', conflict);
  assert.equal(await a.inputValue('[data-field=question]'), '下一站，去哪里？');
  assert.equal(await a.inputValue('[data-field=b]'), '爬山');
  assert.deepEqual(errors.splice(0), [[409, '/api/hall']]);
  const nextRequest = a.waitForRequest(
    (r) =>
      r.url().endsWith('/api/hall') &&
      r.method() === 'POST' &&
      r.postDataJSON()?.op === 'next',
  );
  await tap(a, '.custom .primary');
  assert.equal((await nextRequest).postDataJSON().replay, true);
  await tap(a, '.option');
  await wait(b, '.option');
  await snap(b, 'question');
  await tap(b, '.option');
  await wait(b, '.place');
  assert.equal(await b.locator('.place').count(), 1);
  await c.locator('.option').last().click();
  await wait(a, '.again');
  await snap(a, 'reveal');
  await tap(a, '[data-to="members"]');
  await tap(a, '.line .small');
  await a.getByText('已申请').waitFor();
  await tap(b, '[data-to="members"]');
  await b.getByText('接受好友').click();
  await b.getByText('已是好友').waitFor();
  await tap(a, '.back');
  await tap(a, '.again .glass');
  await tap(a, '[data-game="daily-walk"]');
  await a.getByText('今日排名').waitFor();
  for (const p of [b, c]) {
    await p.getByText('参加这场比赛').click();
    await wait(p, '[data-field="amount"]');
  }
  for (const [p, value] of [
    [a, 30],
    [b, 40],
    [c, 50],
  ]) {
    await p.fill('[data-field="amount"]', String(value));
    await p.getByText('记下成绩').click();
    await p
      .getByText(value + ' 分钟', { exact: false })
      .first()
      .waitFor();
  }
  await a.getByText('50 分钟', { exact: false }).first().waitFor();
  assert.match(await a.locator('.daily .stage').innerText(), /落后 20 分钟/);
  assert.equal(await a.locator('.score.gold .place').innerText(), '3');
  assert.equal(await c.locator('.score.gold .place').innerText(), '1');
  await snap(a, 'daily');
  await a.reload();
  await wait(a, '.team');
  await tap(a, '.back');
  await wait(a, '.mates');
  assert.equal(await a.locator('.roster').innerText(), '小北、阿川');
  assert.equal(
    await a.locator('.line[data-id]').count(),
    1,
    'only the daily race remains listed',
  );
  await snap(a, 'return');
  await tap(a, '.navitem[data-to=friends]');
  await a.getByText('一起玩', { exact: true }).first().click();
  await wait(a, '.code');
  await tap(b, '.back');
  await b.getByText('加入房间', { exact: true }).waitFor();
  await b.getByText('忽略邀请', { exact: true }).waitFor();
  assert.equal(await b.locator('.roster').count(), 0);
  await tap(b, '.intro .primary');
  await b.getByText('2 人 · 管理').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS three browser contexts: invite, timer, custom question, reveal, add friend, daily board, resume and invite friend again',
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
