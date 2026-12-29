// A clean local game only. Don't save invitations, clipboard contents, codes or IDs.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';
const dir = mkdtempSync(join(tmpdir(), 'yipai-round-'));
const app = platform({ port: 54895, dir, localOnly: true });
const origin = await app.start(),
  base = origin + '/mini.html';
const out = process.env.YIPAI_ROUND_SHOTS || 'shots/rounds/current';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const errors = [],
  records = [];
async function api(p, op, data = {}) {
  const resp = await p.request.post(origin + '/api/hall', {
    headers: { Origin: origin },
    data: { op, ...data },
  });
  assert.equal(resp.status(), 200, op);
  return resp.json();
}
const label = (p, name) => p.getByText(name, { exact: true }).first();
async function player(name) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  p.on('pageerror', (e) => errors.push(e.name));
  p.setDefaultTimeout(12500);
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(value) {
          if (window.refuse) throw Error('unavailable');
          window.copied = value;
        },
      },
    });
    Object.defineProperty(navigator, 'share', {
      value: async () => {
        throw new DOMException('cancel', 'AbortError');
      },
    });
  });
  await p.request.get(origin + '/api/hall');
  await api(p, 'profile', { name, avatar: 1 });
  return p;
}
async function inspect(p, name) {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1280, 800],
  ]) {
    await p.setViewportSize({ width, height });
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.querySelectorAll('wx-image')].map((el) => {
          const img = new Image();
          img.src = getComputedStyle(el).backgroundImage.split('"')[1];
          return img.decode();
        }),
      );
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
    const info = await p.evaluate(() => {
      const rect = (n) => n.getBoundingClientRect();
      const btns = [...document.querySelectorAll('[role=button]')].filter(
        (n) => rect(n).height,
      );
      const primary = [...document.querySelectorAll('.primary,.option')];
      const scores = [...document.querySelectorAll('.duel .score')];
      return {
        overflow: document.documentElement.scrollWidth > innerWidth,
        small: btns.filter(
          (n) => Math.min(rect(n).width, rect(n).height) < 43.99,
        ).length,
        offscreen: primary.filter((n) => rect(n).bottom > innerHeight).length,
        ranks: document.querySelectorAll('.duel .place').length,
        selfFirst: scores.length ? scores[0].classList.contains('gold') : null,
        actions: btns.length,
        soloComplete: document.body.innerText.includes('1 / 1 已玩'),
      };
    });
    records.push({ name, width, ...info });
    assert.equal(info.overflow || info.soloComplete, false, name);
    assert.equal(
      info.small + info.offscreen + info.ranks,
      0,
      name + ' ' + width,
    );
    assert.notEqual(info.selfFirst, false, name);
    assert.equal(
      await p
        .locator('.code,.pass-qr,.login-number,.backup-value,[data-field=pin]')
        .count(),
      0,
    );
    await p.screenshot({
      path: join(out, name + '-' + width + '.png'),
      animations: 'disabled',
      fullPage: true,
    });
  }
  await p.setViewportSize({ width: 390, height: 844 });
}
const pick = (p, v) => p.locator('.option[data-value="' + v + '"]').tap();
try {
  const a = await player('阿夏'),
    b = await player('小北'),
    c = await player('南风');
  await a.goto(base);
  await label(a, '开房间').waitFor();
  await inspect(a, 'home');
  await a.goto(base + '#play=number');
  await label(a, '先选一张牌').waitFor();
  await inspect(a, 'hand');
  // Submit once on the server, drop its response, then retry the same move.
  let release;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  const stamps = [];
  await a.route('**/api/hall', async (route) => {
    const op = route.request().postDataJSON();
    if (op?.op !== 'first-number') return route.continue();
    stamps.push(op.stamp);
    if (stamps.length > 1) return route.continue();
    await route.fetch();
    await hold;
    await route.abort('failed');
  });
  await pick(a, 5);
  await a.locator('.chosen[aria-busy=true]').waitFor();
  await a.locator('.option[data-value="3"]').evaluate((n) => n.click());
  release();
  await label(a, '重试').waitFor();
  await a.locator('.option[data-value="1"]').evaluate((n) => n.click());
  await label(a, '重试').click();
  await label(a, '挑战朋友').waitFor();
  assert.equal(stamps.length, 2);
  assert.ok(stamps[0] && stamps[0] === stamps[1]);
  await a.unroute('**/api/hall');
  assert.equal((await api(a, 'home')).rooms.length, 1);
  await label(a, '你选了 5').waitFor();
  await label(a, '挑战朋友').click();
  assert.equal(await a.evaluate(() => window.copied), undefined);
  await inspect(a, 'solo');
  await label(a, '复制给助手').click();
  const promptText = await a.evaluate(() => window.copied);
  assert.ok(promptText.includes('先问我') && promptText.includes('确认后'));
  assert.match(promptText, /不能私发时只拟邀请语/);
  assert.ok(promptText.includes(origin + '/muse'));
  assert.ok(
    promptText
      .split('\n')
      .at(-1)
      .startsWith(base + '#invite='),
  );
  assert.equal(/阿夏|小北|选了 5/.test(promptText), false);
  await label(a, '已复制邀请语').waitFor();
  await a.evaluate(() => {
    delete window.copied;
  });
  await a.evaluate(() => (window.refuse = true));
  const dialog = a.waitForEvent('dialog');
  const copy = label(a, '复制链接').click();
  const prompt = await dialog;
  assert.equal(prompt.type(), 'prompt');
  assert(prompt.defaultValue().startsWith(base + '#invite='));
  await prompt.dismiss();
  await copy;
  assert.equal(await a.locator('.copy-done').count(), 0);
  await a.evaluate(() => (window.refuse = false));
  await label(a, '复制链接').click();
  await label(a, '已复制').waitFor();
  const invite = await a.evaluate(() => window.copied);
  assert(invite.startsWith(base + '#invite='));
  assert.ok(promptText.endsWith('\n' + invite));
  await b.goto(invite);
  await label(b, '先加入，稍后选牌').waitFor();
  await inspect(b, 'invite');
  await label(b, '先加入，稍后选牌').click();
  await b.locator('.option').first().waitFor();
  await a
    .locator('.stage')
    .getByText(/1 \/ 2 已玩/)
    .waitFor();
  await label(a, '等小北选牌').waitFor();
  assert.match(await a.locator('#turn-status').textContent(), /等小北选牌/);
  await a.locator('output').waitFor({ state: 'hidden' });
  await inspect(a, 'waiting');
  assert.equal(await b.getByText(/选了 5/).count(), 0);
  await inspect(b, 'pick');
  await pick(b, 5);
  await label(b, '本局结果').waitFor();
  await label(a, '本局结果').waitFor();
  await label(a, '都选了 5，各得 0 分').waitFor();
  assert.equal(await a.locator('.series-record').count(), 0);
  await b.locator('.next-round').waitFor();
  await inspect(b, 'draw');
  await inspect(a, 'replay');
  await label(a, '再来一局').click();
  await a.locator('.option').first().waitFor();
  await pick(a, 3);
  await b.locator('.option').first().waitFor();
  await pick(b, 5);
  await label(a, '本局结果').waitFor();
  await label(b, '本局结果').waitFor();
  await inspect(a, 'loss');
  await label(b, '你赢了').waitFor();
  await inspect(b, 'win');
  assert.match(await a.locator('.series-record').innerText(), /0 胜 1 平 1 负/);
  assert.match(await b.locator('.series-record').innerText(), /1 胜 1 平 0 负/);
  await c.goto(invite);
  await label(c, '加入房间').waitFor();
  assert.equal(await c.locator('.option').count(), 0);
  await inspect(c, 'late');
  await c.locator('.late-note').waitFor();
  await label(c, '加入房间').click();
  await c.locator('.finished').waitFor();
  await inspect(c, 'watch');
  assert.equal(
    await c.locator('.score,.peer-quick,.option,.series-record').count(),
    0,
  );
  const id = (await api(a, 'home')).rooms[0].id;
  await api(b, 'leave', { id });
  await a.reload();
  await label(a, '本局结果').waitFor();
  assert.equal(await a.locator('.peer-quick').count(), 0);
  await api(c, 'leave', { id });
  await a.reload();
  await label(a, '本局结果').waitFor();
  assert.equal(await a.getByText(/2 \/ 1 已玩/).count(), 0);
  // A cached invite cannot silently answer a later round. Recompute the hand,
  // ask again, and make a lost-response retry reuse the original card.
  const started = await api(a, 'first-number', {
    stamp: 'test-retry',
    value: 3,
  });
  const secondInvite = base + '#invite=' + started.room.code;
  await b.goto(secondInvite);
  await b.locator('.join-hand .option').first().waitFor();
  await api(a, 'next', {
    id: started.room.id,
    seq: 1,
    stamp: 'new-turn',
    game: 'number',
  });
  const refresh = b.waitForResponse(
    (r) =>
      r.url().endsWith('/api/hall') &&
      r.request().postDataJSON()?.op === 'preview',
  );
  await pick(b, 3);
  await refresh;
  await b
    .locator('.join-hand .option[aria-disabled="false"]')
    .first()
    .waitFor();
  assert.equal(
    (await api(b, 'home')).rooms.some((room) => room.id === started.room.id),
    false,
  );
  await api(a, 'play', { id: started.room.id, seq: 2, value: 1 });
  const attempts = [];
  await b.route('**/api/hall', async (route) => {
    const op = route.request().postDataJSON();
    if (op?.op !== 'join-number') return route.continue();
    attempts.push([op.seq, op.value]);
    if (attempts.length > 1) return route.continue();
    await route.fetch();
    await route.abort('failed');
  });
  await pick(b, 5);
  await label(b, '重试').waitFor();
  assert.equal(await b.locator('.join-alone').count(), 0);
  await label(b, '重试').click();
  await label(b, '本局结果').waitFor();
  assert.deepEqual(attempts, [
    [2, 5],
    [2, 5],
  ]);
  assert.equal(await b.locator('.score').count(), 2);
  assert.equal(await b.locator('.reading').first().innerText(), '5 分');
  await b.unroute('**/api/hall');
  writeFileSync(join(out, 'metrics.json'), JSON.stringify(records, null, 2));
  assert.deepEqual(errors, []);
  console.log(
    'Rendered',
    records.length,
    'views. Counts',
    Object.fromEntries(
      ['small', 'overflow', 'offscreen', 'ranks', 'soloComplete'].map((k) => [
        k,
        records.reduce((n, x) => n + Number(x[k]), 0),
      ]),
    ),
  );
} finally {
  app.close();
  await browser.close();
  rmSync(dir, { force: true, recursive: true });
}
