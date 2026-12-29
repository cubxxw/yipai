// Two independent editor pages for the same disposable player. A newer save
// must win and an older edit must survive as a private copy on explicit choice.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
const dir = mkdtempSync(join(tmpdir(), 'workshop-'));
const server = platform({ dir, port: 54918, localOnly: true });
const base = await server.start();
const shots = process.env.YIPAI_HUB_SHOTS;
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const context = await browser.newContext({
  viewport: { width: 320, height: 640 },
});
const errors = [];
context.on('page', (p) => p.on('pageerror', (e) => errors.push(e.name)));
const press = (p, action) => p.locator('[data-a="' + action + '"]').click();
async function check(p, name) {
  for (const width of [320, 390, 1280]) {
    await p.setViewportSize({ width, height: width === 320 ? 640 : 840 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await p.screenshot({
        animations: 'disabled',
        fullPage: name === 'works',
        path: join(shots, 'extra-' + name + width + '.png'),
      });
    }
  }
}
try {
  const a = await context.newPage();
  await a.goto(base + '/#/studio');
  await press(a, 'template:clock');
  await a.fill('#title', '流星经过两秒半');
  await a.fill('#seconds', '2.5');
  assert.match(await a.inputValue('#desc'), /2\.5 秒/);
  assert.equal(await a.inputValue('#title'), '流星经过两秒半');
  await a.fill('#desc', '等流星划过，再按停。');
  await a.fill('#seconds', '2.4');
  assert.equal(await a.inputValue('#desc'), '等流星划过，再按停。');
  await a.fill('#seconds', '2.5');
  await check(a, 'creator');
  const hall = async (client, data) => {
    const r = data
      ? await client.request.post(base + '/api/hall', {
          data,
          headers: { origin: base },
        })
      : await client.request.get(base + '/api/hall');
    assert.ok(r.ok());
    return r.json();
  };
  const other = await browser.newContext();
  const owner = (await hall(other)).me,
    editor = (await hall(context)).me;
  await hall(other, { op: 'friend', code: editor.code });
  await hall(context, { op: 'friend', id: owner.id });
  await a.focus('#title');
  const { room } = await hall(other, {
    op: 'create',
    stamp: crypto.randomUUID(),
    game: 'number',
    friends: [editor.id],
  });
  await a.waitForSelector('#room-inbox [data-join]');
  assert.equal(await a.evaluate(() => document.activeElement.id), 'title');
  const popup = a.waitForEvent('popup');
  await a.locator('#room-inbox [data-join]').click();
  const playing = await popup;
  await playing.waitForSelector('.number-room .option');
  assert.equal(new URL(playing.url()).hash, '#room=' + room.id);
  await playing.close();
  await hall(other, { op: 'leave', id: room.id });
  await other.close();
  assert.equal(await a.inputValue('#title'), '流星经过两秒半');
  await a.bringToFront();
  await press(a, 'save');
  await a.locator('.workshop .my-work').waitFor();
  const edit = await a
    .locator('.my-work a[href^="#/edit/"]')
    .getAttribute('href');
  const b = await context.newPage();
  await b.goto(base + '/' + edit);
  await b.fill('#title', '另一个版本');
  await a.goto(base + '/' + edit);
  await a.fill('#title', '今晚的流星');
  await press(a, 'publish');
  await a.locator('.tile').first().waitFor();
  const conflict = b.waitForResponse(
    (r) => r.url() === base + '/api/save' && r.status() === 409,
  );
  await press(b, 'publish');
  await conflict;
  await b.locator('dialog [data-a=save-copy]').waitFor();
  if (shots) await b.screenshot({ path: join(shots, 'extra-conflict.png') });
  await press(b, 'save-copy');
  await b.locator('.my-work [data-a^="discard:"]').waitFor();
  const data = await (await context.request.get(base + '/api/boot')).json();
  assert.equal(data.mine.length, 2);
  const live = data.mine.find((g) => g.published);
  assert.equal(live.draft.title, '今晚的流星');
  assert.equal(live.version, 1);
  assert.equal(data.mine.find((g) => !g.published).draft.title, '另一个版本');
  await check(b, 'works');
  await a.goto(base + '/mini.html');
  await a.waitForSelector('.flow-deck .game');
  for (const width of [320, 390, 1280]) {
    await a.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    const rows = await a.locator('.flow-deck .game').evaluateAll((nodes) => {
      const lines = {};
      for (const node of nodes) {
        const y = Math.round(node.getBoundingClientRect().top);
        lines[y] = (lines[y] || 0) + 1;
      }
      return Object.values(lines);
    });
    assert.deepEqual(rows, [3, 2, 2]);
    if (shots && width === 390)
      await a.screenshot({
        path: join(shots, 'extra-remix-grid.png'),
        fullPage: true,
        mask: [a.locator('.self-code,.code,.pass-qr')],
      });
  }
  await b.bringToFront();
  await press(b, 'manage:' + live.id);
  await b.getByText('今晚的流星 · v1').waitFor();
  await press(b, 'hide:' + live.id);
  await b.getByText(/已下架/).waitFor();
  assert.equal(await b.locator('.my-work [data-a^="discard:"]').count(), 2);
  assert.deepEqual(errors, []);
  console.log(
    'PASS two editors, protected public revision, private copy and unpublish at three widths',
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
