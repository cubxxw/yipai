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
    if (name === 'creator') {
      const layout = await p.evaluate(() => ({
        form: document.querySelector('.form').getBoundingClientRect().bottom,
        top: document.querySelector('.foot').getBoundingClientRect().top,
        end: document.querySelector('[data-a=publish]').getBoundingClientRect()
          .bottom,
      }));
      assert.ok(
        layout.form <= layout.top && (width < 1280 || layout.end <= 840),
        JSON.stringify(layout),
      );
    }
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
  await a.goto(base + '/#/community');
  const emptyScene = a.locator('.community-empty img');
  await emptyScene.waitFor();
  await emptyScene.evaluate((img) => img.decode());
  await check(a, 'empty-community');
  await a.goto(base + '/mini.html');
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
  await a.locator('.hall-links [href$="#friends"]').click();
  await a.getByText('离开创作页？').waitFor();
  await a.keyboard.press('Escape');
  assert.equal(await a.inputValue('#title'), '流星经过两秒半');
  assert.equal(await a.inputValue('#seconds'), '2.5');
  const exit = a.waitForEvent('dialog').then(async (dialog) => {
    assert.equal(dialog.type(), 'beforeunload');
    await dialog.dismiss();
  });
  await a.evaluate(() => history.back());
  await exit;
  assert.equal(await a.inputValue('#title'), '流星经过两秒半');
  await a.evaluate(() => {
    location.hash = '/mine/works';
  });
  await a.getByText('离开创作页？').waitFor();
  await a.keyboard.press('Escape');
  assert.equal(await a.inputValue('#seconds'), '2.5');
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
  assert.equal(await a.inputValue('#title'), '流星经过两秒半');
  await a.bringToFront();
  assert.equal(await a.evaluate(() => document.activeElement.id), 'title');
  let resume;
  const gate = new Promise((resolve) => {
    resume = resolve;
  });
  await a.route(
    '**/api/save',
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  await press(a, 'save');
  await a.locator('main[inert][aria-busy="true"]').waitFor();
  await a.evaluate(() => document.getElementById('title').focus());
  await a.keyboard.type('forbidden');
  assert.equal(await a.inputValue('#title'), '流星经过两秒半');
  resume();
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
  const draftId = data.mine.find((g) => !g.published).id;
  await a.goto(base + '/#/edit/' + draftId);
  await a.fill('#title', '保留我写的版本');
  await press(b, 'discard:' + draftId);
  await press(b, 'erase:' + draftId);
  await b
    .locator('[data-a="discard:' + draftId + '"]')
    .waitFor({ state: 'detached' });
  await press(a, 'save');
  await a.getByText('原草稿已删除', { exact: true }).waitFor();
  await press(a, 'save-copy');
  await a.locator('.my-work [data-a^="discard:"]').waitFor();
  const copies = (await (await context.request.get(base + '/api/boot')).json())
    .mine;
  assert.equal(copies.length, 2);
  assert.ok(
    copies.some(
      (g) =>
        !g.published && g.id !== draftId && g.draft.title === '保留我写的版本',
    ),
  );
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
  await b.keyboard.press('Escape');
  const round = async (version) => {
    const { room } = await hall(context, {
      op: 'create',
      game: live.id,
      version,
      stamp: crypto.randomUUID(),
    });
    await hall(other, { op: 'enter', code: room.code });
    const play = { op: 'play', id: room.id, seq: 1 };
    await hall(context, { ...play, value: 2510 });
    await hall(other, { ...play, value: 2660 });
  };
  await round(1);
  await b.goto(base + '/' + edit);
  await b.fill('#seconds', '2.7');
  await press(b, 'publish');
  await b.locator('.tile').first().waitFor();
  await round(2);
  await a.setViewportSize({ width: 390, height: 844 });
  await a.goto(base + '/mini.html#records');
  await a.getByText(/按玩法看胜负/).click();
  await a.getByText('同一玩法的不同版本分别统计。').waitFor();
  assert.equal(await a.locator('.variant-score').count(), 2);
  await a
    .locator('.round-log .line')
    .filter({ hasText: '今晚的流星 · v1' })
    .click();
  await a.getByText(/本局仍按旧版计分/).waitFor();
  if (shots)
    await a.screenshot({
      path: join(shots, 'extra-versions.png'),
      fullPage: true,
      mask: [a.locator('.self-code,.code,.pass-qr')],
    });
  await a.getByText('查看新版', { exact: true }).click();
  await a.locator('.suggestion [data-version="2"]').waitFor();
  assert.equal(
    (await a.locator('.suggestion .edition').innerText()).trim(),
    'v2',
  );
  await a.locator('.back').click();
  await a.waitForSelector('.round-log');
  if (!(await a.getByText('回到房间', { exact: true }).count()))
    await a
      .locator('.round-log .line')
      .filter({ hasText: '今晚的流星 · v1' })
      .click();
  await a.getByText('回到房间', { exact: true }).click();
  await a.locator('.again .primary').first().click();
  const upgrade = a.locator('dialog.decision[open]');
  await upgrade.getByText('使用新版规则？').waitFor();
  assert.match(await upgrade.innerText(), /v1.*v2/);
  if (shots)
    await a.screenshot({
      path: join(shots, 'extra-upgrade.png'),
      mask: [a.locator('.self-code,.code,.pass-qr')],
    });
  await a.keyboard.press('Escape');
  await a.locator('.again .primary').first().click();
  await upgrade.getByText('用新版开局').click();
  await a.waitForSelector('.timing');
  await a.goto(base + '/mini.html#records');
  await a.waitForSelector('.round-log');
  await b.goto(base + '/#/mine/works');
  await press(b, 'manage:' + live.id);
  await b.getByText('今晚的流星 · v2').waitFor();
  await b.getByText(/所有版本的单人及好友挑战累计/).waitFor();
  await press(b, 'hide:' + live.id);
  await b.getByText('确认下架').waitFor();
  await b.keyboard.press('Escape');
  assert.ok(
    (await (await context.request.get(base + '/api/boot')).json()).list.some(
      (g) => g.id === live.id,
    ),
  );
  await press(b, 'manage:' + live.id);
  await press(b, 'hide:' + live.id);
  await press(b, 'confirm-hide:' + live.id);
  await b.getByText(/已下架/).waitFor();
  assert.equal(await b.locator('.my-work [data-a^="discard:"]').count(), 2);
  await a.reload();
  await a.locator('.round-log .line').first().click();
  await a.getByText('玩法已下架，保留本局成绩。').waitFor();
  const oldGames = (await hall(context, { op: 'records' })).records.entries;
  assert.ok(oldGames.every((g) => !g.rematch && !g.update));
  await other.close();
  assert.deepEqual(errors, []);
  console.log(
    'PASS two editors, protected public revision, private copy and unpublish at three widths',
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
