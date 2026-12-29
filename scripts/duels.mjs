import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'yipai-duels-'));
const server = platform({
  port: 54821,
  dir,
  localOnly: true,
  questioner: async () => ({
    theme: 5,
    question: '雨刚停，你会推开哪扇门？',
    labels: ['旧书店', '市集'],
    pick: 0,
    why: '我猜你会先找本书。',
  }),
});
const url = await server.start(),
  browser = await chromium.launch({ channel: 'chrome' });
mkdirSync('shots', { recursive: true });
const errors = [];
async function page(name) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  p.setDefaultTimeout(8500);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  await p.goto(url + '/#/quick');
  await p.waitForSelector('.duo');
  await post(p, 'profile', { name, avatar: name === '小北' ? 1 : 2 });
  await p.reload();
  await p.waitForSelector('.duo');
  return p;
}
async function post(p, action, data) {
  const res = await p.request.post(url + '/api/' + action, {
    headers: { origin: url },
    data,
  });
  assert.equal(res.status(), 200, action);
  return res.json();
}
const click = (p, key) =>
  p
    .locator('[data-a="' + key + '"]')
    .first()
    .click();
const tap = (p, i) => p.locator('[data-pick="' + i + '"]').tap();
const screen = async (p, name) => {
  await p.evaluate(() =>
    Promise.all(Array.from(document.images, (i) => i.decode())),
  );
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await p.screenshot({
    animations: 'disabled',
    path: 'shots/' + name + '.png',
  });
};
const a = await page('小北'),
  b = await page('阿夏'),
  c = await page('秋雨');
async function send(p) {
  await click(p, 'challenge');
  if (await p.locator('[data-a="invite:link"]').isVisible())
    await click(p, 'invite:link');
  const link = await p
    .locator('#popup[open] input[aria-label=邀请链接]')
    .inputValue();
  await click(p, 'close');
  return link;
}
try {
  await tap(a, 1);
  await a.getByText('小拍猜错了').waitFor();
  await screen(a, 'first');
  await click(a, 'pass');
  await tap(a, 1);
  await a.getByText('后手赢了！').waitFor();
  await click(a, 'exitPass');
  const link = await send(a);
  await b.goto(link);
  await b.waitForSelector('.blind');
  await screen(b, 'guest');
  await tap(b, 1);
  await b.getByText('你赢了！').waitFor();
  await a.getByText('阿夏赢了！').waitFor();
  await screen(b, 'duel');
  await click(b, 'rematch');
  await b.waitForSelector('.blind');
  assert.doesNotMatch(await b.locator('.blind').innerText(), /明早醒来/);
  await tap(b, 0);
  await b.locator('[data-a^="invite:"]').click();
  await b.waitForSelector('.waiting');
  await a.goto(url + '/#/friends');
  await a.locator('a.entry').first().click();
  await tap(a, 0);
  await b.waitForSelector('.tally');
  console.log(
    'touch, handoff, human duel, automatic reveal and directed rematch OK',
  );
  await a.goto(url + '/#/mine');
  await click(a, 'local-agent');
  await click(a, 'prepare');
  await a.getByText('雨刚停，你会推开哪扇门？').waitFor();
  await tap(a, 0);
  await a.getByText('Codex猜中了！').waitFor();
  const ai = await send(a);
  await c.goto(url + '/#/mine');
  await click(c, 'local-agent');
  await c.locator('dialog details summary').click();
  await click(c, 'manual-device');
  await c.fill('#botName', '月球');
  await click(c, 'pair');
  const token = await c.locator('#agentKey').inputValue();
  await click(c, 'close');
  await c.goto(ai);
  await click(c, 'delegate');
  await c.waitForSelector('[data-a=recall]');
  const res = await fetch(url + '/api/agent/v1/guess', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ room: ai.split('/').pop(), pick: 1 }),
  });
  assert.equal(res.status, 200);
  await c.getByText('Codex赢了！').waitFor();
  await a.getByText('Codex赢了！').waitFor();
  await screen(c, 'agents');
  console.log(
    'simulated model, pairing, delegated prediction and feedback UI OK',
  );
  await c.goto(url + '/#/quick');
  await c.waitForSelector('.duo');
  await tap(c, 0);
  await click(c, 'seek');
  await click(c, 'joinSearch');
  await c.waitForSelector('[data-a=leave]');
  const d = await page('知夏');
  await tap(d, 0);
  await click(d, 'seek');
  await click(d, 'joinSearch');
  await d.getByText('你们都选了「海边」').waitFor();
  await c.getByText('你们都选了「海边」').waitFor();
  await screen(d, 'match');
  await d.locator('[data-a^="friend:"]').click();
  await c.locator('[data-a^="friend:"]').first().click();
  await c.waitForSelector('[data-a^="versus:"]');
  console.log('opt-in discovery and acceptance OK');
  const solo = await post(a, 'play', {
    id: 'clock',
    version: 2,
    stamp: randomUUID(),
    answer: { ms: 3012 },
    params: { q: 0 },
  });
  const invite = await post(a, 'invite', { id: solo.id, stamp: randomUUID() });
  await post(b, 'join', { id: invite.id, answer: { ms: 3004 } });
  await b.goto(url + '/#/r/' + invite.id);
  await b.getByText('你赢了 8 毫秒').waitFor();
  await screen(b, 'eight-ms');
  await a.goto(url + '/#/g/clock');
  await a.locator('.timepad').focus();
  await a.keyboard.press('Space');
  await a.waitForSelector('.held');
  await a.keyboard.press('Space');
  await a.waitForSelector('.instant');
  await a.goto(url + '/#/g/steps');
  await a.fill('.measure input', '8700');
  await a.locator('.measure button').click();
  await a.waitForSelector('.instant');
  await b.goto(await send(a));
  await b.fill('.measure input', '8802');
  await b.locator('.measure button').click();
  await b.waitForSelector('.instant');
  assert.match(await b.locator('.instant').innerText(), /102/);
  await screen(b, 'steps-duel');
  await b.goto(url + '/#/g/steps');
  await b.waitForSelector('.measure input');
  assert.equal(await b.locator('.measure input').inputValue(), '8802');
  console.log('8 ms comparison, keyboard, step gap and personal autofill OK');
  assert.deepEqual(errors, []);
} catch (e) {
  for (const p of [a, b, c])
    console.log((await p.locator('body').innerText()).slice(0, 190));
  console.log(errors);
  throw e;
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
