// Exercise the compiled shared template with isolated local players. Instrument
// only animation IDs. No player, device, or invitation data is recorded.
import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'hall-motion-'));
const server = platform({ port: 54879, dir, localOnly: true });
const base = (await server.start()) + '/mini.html';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const errors = [];
async function page(width) {
  const p = await browser.newPage({
    viewport: { width, height: 880 },
    hasTouch: width < 820,
    isMobile: width < 820,
  });
  p.setDefaultTimeout(10500);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    window.effects = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      window.effects.push(options?.id || 'press');
      return animate.call(this, frames, options);
    };
  });
  return p;
}
const reveals = (p) =>
  p.evaluate(() => window.effects.filter((x) => x === 'yipai-reveal').length);
const focused = (p, s) => p.locator(s + ':focus').count();
try {
  const a = await page(1366),
    b = await page(390);
  await a.goto(base);
  const card = a.locator('[data-game=clock]');
  await card.hover({ position: { x: 38, y: 30 } });
  await a.waitForSelector('.game.tilt');
  await a.waitForFunction(() =>
    getComputedStyle(document.querySelector('.tilt')).transform.startsWith(
      'matrix3d',
    ),
  );
  await a.mouse.move(8, 8);
  assert.equal(await a.locator('.tilt').count(), 0);
  await a.emulateMedia({ reducedMotion: 'reduce' });
  await card.hover();
  await a.mouse.down();
  assert.equal(await a.locator('.tilt,.touch-light').count(), 0);
  assert.equal(
    await card.evaluate((n) => getComputedStyle(n).transform),
    'none',
  );
  await a.mouse.move(2, 2);
  await a.mouse.up();
  await card.waitFor();
  await a.emulateMedia({ reducedMotion: 'no-preference' });
  await card.focus();
  await a.keyboard.down('Space');
  await a.locator('.game.pressed').waitFor();
  await a.keyboard.press('Tab');
  await a.keyboard.up('Space');
  assert.equal(await a.locator('.game.pressed,.timing').count(), 0);
  await card.press('Space');
  await a.locator('.suggestion .primary').click();
  await a.locator('.timing').focus();
  await a.keyboard.down('Enter');
  await a.keyboard.down('Enter');
  assert.equal(await focused(a, '.timing.lit'), 1);
  assert.equal(await a.locator('.touch-light').count(), 0);
  await a.keyboard.up('Enter');
  let submitted = 0;
  await a.route('**/api/hall', async (route) => {
    if (route.request().postDataJSON()?.op === 'play') {
      submitted++;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    await route.continue();
  });
  await a.keyboard.press('Enter');
  await a.keyboard.press('Enter');
  await a.locator('.place').first().waitFor();
  assert.equal(submitted, 1);
  await a.unroute('**/api/hall');
  await a.locator('.back').click();
  await a.locator('[data-game=number]').click();
  await a.locator('.suggestion .primary').click();
  await a.locator('[data-to=invite]').click();
  const code = await a.locator('.code').innerText();
  await a.locator('.back').click();
  await b.goto(base);
  await b.locator('.intro .glass').tap();
  assert.ok(await b.evaluate(() => window.effects.includes('press')));
  await b.locator('[data-field=code]').fill(code);
  await b.getByText('先加入，稍后选牌', { exact: true }).tap();
  await b.locator('.option').first().waitFor();
  const colors = await b
    .locator('.option')
    .evaluateAll((ns) => ns.map((n) => getComputedStyle(n).backgroundColor));
  assert.equal(new Set(colors).size, 1);
  await b.getByText('3', { exact: true }).tap();
  await a
    .locator('.stage')
    .getByText(/1 \/ 2 已玩/)
    .waitFor();
  assert.equal(await a.getByText('选了 3').count(), 0);
  await a.getByText('5', { exact: true }).click();
  // Guest polling and the host's POST complete independently.
  await a.locator('.finished').waitFor();
  await b.locator('.stage').getByText('你落后 2 分').waitFor();
  assert.equal(await b.locator('.duel .gold .reading').innerText(), '3 分');
  assert.equal(await reveals(a), 1);
  assert.equal(await reveals(b), 1);
  await a.locator('.again .primary').click();
  await b.getByText('第 2 局').waitFor();
  await a.getByText('1', { exact: true }).click();
  await b.getByText('1', { exact: true }).tap();
  await a.locator('.finished').waitFor();
  await b.locator('.finished').waitFor();
  await a.waitForResponse((r) => r.url().endsWith('/api/hall'));
  assert.equal(await reveals(a), 2);
  assert.equal(await reveals(b), 2);
  await b.reload();
  await b.locator('.finished').waitFor();
  assert.equal(await reveals(b), 0);
  await b.emulateMedia({ reducedMotion: 'reduce' });
  await a.locator('.again .primary').click();
  await b.getByText('第 3 局').waitFor();
  await a.getByText('3', { exact: true }).click();
  await b.getByText('5', { exact: true }).tap();
  await b.locator('.finished').waitFor();
  assert.deepEqual(await b.evaluate(() => window.effects), []);
  await b.close();
  await a.close();
  // Fixtures affect the number of previous rooms and invitations only.
  const c = await page(1366);
  let refresh = 0;
  await c.route('**/api/hall', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const entry = { title: '停在 3 秒', team: '小北', count: 2 };
    json.rooms = Array.from({ length: 8 }, (_, i) => ({
      ...entry,
      id: 'r' + i,
    }));
    json.invites = [0, 1, 2].map((i) => ({
      id: 'pending' + i,
      owner: { name: '测试玩家' + i },
      title: '测试邀请',
      count: 1,
    }));
    json.rooms[7].title += ' ' + ++refresh;
    await route.fulfill({ response, json });
  });
  await c.goto(base);
  const toggle = c.locator('.disclosure');
  await toggle.waitFor();
  assert.equal(await c.locator('.line[data-id]').count(), 1);
  assert.equal(await c.locator('.line .small').count(), 2);
  await toggle.press('Enter');
  await c.waitForSelector('.disclosure[aria-expanded=true]');
  assert.equal(await c.locator('.line[data-id]').count(), 8);
  await c.getByText(/停在 3 秒 2/).waitFor();
  assert.equal(await focused(c, '.disclosure'), 1);
  await c.keyboard.press('Space');
  assert.equal(await focused(c, '.disclosure'), 1);
  assert.equal(await c.locator('.line[data-id]').count(), 1);
  assert.equal(await c.locator('.line .small').count(), 2);
  assert.deepEqual(errors, []);
  console.log(
    'PASS tilt, cancel, keyboard, timer, touch, single reveal for both players, reduced motion, history refresh',
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
