import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { base } from '../public/shared/rules.mjs';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'yipai-ui-')),
  server = platform({
    dir,
    port: 54819,
    localOnly: true,
    ...(process.env.LIVE
      ? {}
      : { composer: async () => ({ ...base('story'), title: '两张车票' }) }),
  });
const url = await server.start();
const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
const page = async (width = 390, height = 844) => {
  const p = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('PAGE ERROR', e.message);
  });
  p.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.url() + ' ' + res.status());
  });
  return p;
};
const shot = async (p, k) => {
  await p.evaluate(() =>
    Promise.all(Array.from(document.images, (x) => x.decode())),
  );
  await p.screenshot({ path: 'shots/' + k + '.png', animations: 'disabled' });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    k + ' overflow',
  );
};
const go = async (p, k, t) => {
  await p.goto(url + '/#/' + k);
  await p.waitForSelector(t);
};
const act = (p, a) => p.locator('[data-a="' + a + '"]').click();
const visible = (p, s) => p.waitForSelector(s);
mkdirSync('shots', { recursive: true });
const a = await page(),
  b = await page(741, 975),
  c = await page(1360, 940);
try {
  for (const [p, name] of [
    [a, 'mobile'],
    [b, 'tablet'],
    [c, 'desktop'],
  ]) {
    await go(p, 'quick', '.featured [data-pick]');
    assert.equal(await p.locator('.tile').count(), 4);
    await shot(p, name);
  }
  const hub =
    (await a.locator('.create').getAttribute('href')) === '/mini.html#create';
  await a.locator('.create').click();
  if (hub) await a.locator('[data-path=studio]').click();
  await visible(a, '.form');
  await act(a, 'smart');
  await visible(a, '#idea');
  await shot(a, 'composer');
  if (process.env.LIVE) {
    await a.fill(
      '#idea',
      '好朋友两人互相隐瞒自己是外星人，设计一个只有两个选项的 story 故事，四种结局分别搞笑且发生在夜车上。',
    );
    await act(a, 'compose');
    await a.waitForSelector('.stage', { timeout: 150000 });
    await shot(a, 'generated');
    console.log('live', await a.locator('.lines').innerText());
    await a.locator('[data-choice]').first().click();
    await visible(a, '.receipt');
    await act(a, 'publish');
    await visible(a, '.tile');
    console.log('published', await a.locator('.legend').first().innerText());
    await a.locator('.tile').first().click();
    await a.locator('[data-choice]').first().click();
    await visible(a, '.receipt');
    await act(a, 'sequel');
    await a.waitForSelector('.stage', { timeout: 160000 });
    console.log('sequel', await a.locator('.lines').innerText());
    await shot(a, 'sequel');
  } else {
    await act(a, 'manual');
    await act(a, 'template:number');
    await visible(a, '.form');
    await shot(a, 'edit');
    await a.fill('#title', '想得一样');
    await a.selectOption('#rule', 'twins');
    await a.fill('#n2', '12');
    await act(a, 'preview');
    await visible(a, '.cards');
    await shot(a, 'custom');
    await a.locator('.card').last().click();
    await visible(a, '.player .receipt');
    const published = a.waitForResponse((r) => r.url() === url + '/api/save');
    await act(a, 'publish');
    assert.equal((await published).ok(), true);
    await visible(a, '.tile');
    await go(b, 'community', '.tile');
    await b.locator('.tile').first().click();
    await b.getByRole('button', { name: '选 12' }).click();
    await visible(b, '.receipt');
    await act(b, 'challenge');
    await act(b, 'invite:three');
    const link = await b.locator('#panel input').inputValue();
    await act(b, 'close');
    await a.goto(link);
    await a.locator('.card').first().click();
    await visible(a, '.waiting');
    await c.goto(link);
    await c.locator('.card').first().click();
    for (const p of [a, b, c]) await visible(p, '.receipt');
    await shot(a, 'reveal');
    console.log('publish, 3 real contexts and automatic reveal OK');
    await act(a, 'connect');
    await a.locator('[data-a^="friend:"]').first().click();
    await go(b, 'friends', '[data-a^="friend:"]');
    await b.locator('[data-a^="friend:"]').click();
    await b.locator('[data-a^="versus:"]').click();
    await b.locator('#matches a[href^="#/g/meet/"]').click();
    await b.locator('.harbor').click();
    await b.locator('[data-a^="invite:"]').click();
    await go(a, 'friends', 'a[href^="#/r/"]');
    await a.locator('a[href^="#/r/"]').first().click();
    await visible(a, '.harbor');
    await shot(a, 'meet');
    await a.locator('.harbor').click();
    await visible(b, '.pins');
    await shot(b, 'paired');
    console.log('friends, direct challenge and join OK');
    for (const [k, t] of [
      ['know', '.choice'],
      ['story', '.stage'],
      ['clock', '.timepad'],
      ['steps', '.measure input'],
      ['number', '.card'],
      ['fire', '.lightbox canvas'],
      ['seek', '.night'],
    ]) {
      await go(a, 'g/' + k, t);
      await shot(a, k);
      if (k === 'know') {
        await a.locator(t).first().click();
      }
      if (k === 'steps') {
        await a.locator(t).fill('8750');
        await a.locator('.measure button').click();
      }
      if (k === 'number') await a.locator(t).first().click();
      if (k === 'story') await a.locator('[data-choice]').first().click();
      if (k === 'clock') {
        await a.locator(t).click();
        await a.locator(t).click({ delay: 330 });
      }
      if (k === 'fire') {
        await a.mouse.move(122, 339);
        await a.mouse.down();
        await a.mouse.move(252, 240, { steps: 25 });
        await a.mouse.move(186, 426, { steps: 14 });
        await a.mouse.up();
      }
      if (k === 'seek') {
        const night = a.locator(t);
        await a.mouse.move(155, 390);
        await a.mouse.down();
        for (let i = 0; i < 4 && (await night.isVisible()); i++) {
          const rect = await a
            .locator('.little')
            .boundingBox({ timeout: 900 })
            .catch(() => null);
          if (rect)
            await a.mouse.move(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            );
        }
        await a.mouse.up();
      }
      await visible(a, '.receipt');
      await shot(a, k + '-result');
      if (k === 'fire') {
        await act(a, 'pass');
        await visible(a, '.lightbox canvas');
        await a.mouse.move(122, 290);
        await a.mouse.down();
        await a.mouse.move(225, 416, { steps: 28 });
        await a.mouse.up();
        await visible(a, '#showfire');
        await a.waitForTimeout(1750);
        await shot(a, 'together');
      }
      if (k === 'story') {
        await act(a, 'pass');
        await a.locator('[data-choice]').last().click();
        await visible(a, '.pairing');
        await shot(a, 'pass');
        await act(a, 'sequel');
        await visible(a, '.stage');
        await act(a, 'previewBack');
        await visible(a, '#idea');
      }
      console.log(k, 'OK');
    }
    // Finishing B in the background must not retarget A's editor or publish B.
    const boot = async () => (await a.request.get(url + '/api/boot')).json();
    const prior = (await boot()).mine.find((g) => g.draft.title === '想得一样');
    const background = await a.request.post(url + '/api/compose', {
      headers: { origin: url },
      data: { idea: '生成另一份草稿' },
    });
    assert.equal(background.ok(), true);
    const result = (await boot()).job;
    assert.equal(result.state, 'ready');
    await go(a, 'edit/' + prior.id, '.form');
    await a.getByText(/已保存到「我的创作」/).waitFor();
    assert.equal(await a.inputValue('#title'), '想得一样');
    await a.fill('#title', '只修改这份');
    await act(a, 'publish');
    await visible(a, '.tile');
    const saved = (await boot()).mine;
    assert.equal(
      saved.find((g) => g.id === prior.id).draft.title,
      '只修改这份',
    );
    const separate = saved.find((g) => g.id === result.id);
    assert.equal(separate.draft.title, '两张车票');
    assert.equal(separate.published, false);
    await go(a, 'studio', '.form');
    await act(a, 'smart');
    await a.fill('#idea', '试试夜车');
    await act(a, 'compose');
    await visible(a, '.stage');
    await a.locator('[data-choice]').first().click();
    await act(a, 'publish');
    await visible(a, '.tile');
    await a.getByText('两张车票').click();
    await visible(a, '.stage');
    await a.locator('[data-choice]').first().click();
    await act(a, 'challenge');
    if (await a.locator('[data-a="invite:link"]').isVisible())
      await act(a, 'invite:link');
    await visible(a, '[data-a=copy]');
    await act(a, 'close');
    await a.setViewportSize({ width: 320, height: 568 });
    await go(a, 'quick', '.featured [data-pick]');
    await shot(a, 'small');
  }
  assert.deepEqual(errors, []);
  console.log('PASS');
} catch (e) {
  for (const p of [a, b, c])
    console.log(p.url(), (await p.locator('body').innerText()).slice(0, 170));
  throw e;
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
