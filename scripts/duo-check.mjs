import { acceptTestDecisions } from './test-consent.mjs';
// Private test server, two browser identities and synthetic Agent clients. No social delivery.
import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'yipai-duo-'));
const server = platform({ dir, port: 54894, localOnly: true });
const origin = await server.start();
const base = origin + '/mini.html';
const out = process.env.YIPAI_HALL_SHOTS || 'shots/duo';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const errors = [];
async function player(width, name) {
  const page = await browser.newPage({
    viewport: { width, height: 820 },
    hasTouch: true,
    isMobile: true,
  });
  page.on('dialog', (d) => d.accept());
  await acceptTestDecisions(page);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), new URL(r.url()).pathname]);
  });
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.locator('[data-game="twist"]').waitFor();
  await hall(page, { op: 'profile', name, avatar: 1 });
  return page;
}
async function hall(page, b) {
  const r = await page.request.post(origin + '/api/hall', {
    headers: { origin },
    data: b,
  });
  assert(r.ok(), String(r.status()));
  return r.json();
}
async function agent(page) {
  const post = async (op, b = {}, bearer) => {
    const r = await fetch(origin + '/api/agent/v1/' + op, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(bearer ? { authorization: 'Bearer ' + bearer } : {}),
      },
      body: JSON.stringify(b),
    });
    assert(r.ok, op + ' ' + r.status);
    return r.json();
  };
  const { token, code } = await post('connect');
  await hall(page, { op: 'confirm-device', code });
  return (op, b) => post(op, b, token);
}
async function snap(page, name) {
  assert.deepEqual(errors, []);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    name + ' overflow',
  );
  await page.screenshot({
    path: join(out, name + '.png'),
    fullPage: true,
    animations: 'disabled',
  });
}
const click = (p, t) => p.getByText(t, { exact: true }).first().click();
const wait = (p, s) => p.locator(s).first().waitFor();
const at = async (p, t) => {
  await p.locator('video').evaluate((v, t) => {
    v.pause();
    v.currentTime = t;
  }, t);
  await p.waitForFunction((t) => {
    const v = document.querySelector('video');
    return !v.seeking && Math.abs(v.currentTime - t) < 0.1;
  }, t);
  await p.waitForTimeout(270);
};
let a, b;
try {
  a = await player(390, '小北');
  b = await player(320, '阿澄');
  await snap(a, '01-home');
  await a.locator('[data-game="twist"]').click();
  await a.locator('.suggestion .primary').click();
  await click(a, '试试「合照能发吗」');
  await snap(a, '02-author');
  await click(a, '锁定答案，开始挑战');
  await wait(a, '.pair-pick');
  const id = new URLSearchParams(new URL(a.url()).hash.slice(1)).get('room');
  const { room } = await hall(a, { op: 'room', id });
  await b.goto(base + '#invite=' + room.code);
  await wait(b, '.preview .primary');
  await b.locator('.preview .primary').click();
  await wait(b, '.duo-question');
  assert(!(await b.getByText('小满只同意私发。').count()));
  await snap(b, '03-guest');
  await click(b, '录入 Agent 的回答');
  await b.fill('[data-field="reason"]', '群里还有其他人');
  await b.locator('.manual-options [data-value="1"]').click();
  await wait(b, '.finished');
  await wait(a, '.finished');
  await snap(b, '04-twist');
  await click(b, '我也出一题');
  assert.equal(await b.inputValue('[data-field="question"]'), '');
  await b.locator('.back').click();
  await wait(b, '.finished');
  await a.locator('.again .glass').click();
  const left = await agent(a),
    right = await agent(b);
  await a.locator('[data-game="exam"]').click();
  for (const page of [a, b]) {
    await page.getByText(/让 .* 答这一题/).click();
    await page.getByText('撤回本局授权').waitFor();
  }
  const [x] = (await left('desk')).duels;
  assert.deepEqual([x], (await right('desk')).duels);
  await left('solve', { room: id, seq: x.seq, pick: 0, reason: '测试回执甲' });
  await wait(a, '.pair-pick');
  assert(!(await b.getByText('测试回执甲').count()));
  await snap(b, '05-exam');
  await right('solve', { room: id, seq: x.seq, pick: 1, reason: '测试回执乙' });
  await wait(a, '.finished');
  await wait(b, '.finished');
  await snap(a, '06-exam-reveal');
  await click(a, '用这道题给朋友加一关');
  assert.equal(await a.inputValue('[data-field="question"]'), x.question);
  await a.locator('.back').click();
  await a.locator('.again .glass').click();
  await a.locator('[data-game="reel"]').click();
  await wait(b, '.film');
  const file = join(dir, 'synthetic.mp4');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=24:duration=7',
    '-an',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    file,
  ]);
  const chooser = a.waitForEvent('filechooser');
  await click(a, '选一段共同的视频');
  await (await chooser).setFiles(file);
  for (const page of [a, b]) {
    await wait(page, 'video');
    await page.waitForFunction(
      () => document.querySelector('video').readyState >= 2,
    );
  }
  await at(a, 2.3);
  await click(a, '选中当前这一秒');
  await wait(a, '.pair-pick');
  await b.getByText(/1 \/ 2 已锁定/).waitFor();
  assert.equal(await b.locator('.pair-pick').count(), 0);
  await at(b, 5.3);
  await snap(b, '07-reel');
  await click(b, '选中当前这一秒');
  for (const page of [a, b]) await page.getByText('你们相差 3 秒').waitFor();
  await snap(a, '08-reel-reveal');
  await a.locator('[data-second="5"]').click();
  await a.waitForFunction(
    () => document.querySelector('video').currentTime === 5,
  );
  await a.reload();
  await wait(a, 'video');
  await wait(a, '.finished');
  await click(a, '再选一段');
  await b.getByText(/等房主分享/).waitFor();
  assert(!(await b.locator('video').count()));
  await a.getByText(/此前的对局/).click();
  await wait(a, '.history');
  await snap(a, '09-history');
  await a.locator('.back').click();
  await a.getByText('换游戏', { exact: true }).click();
  await a.locator('[data-game="exam"]').click();
  for (const page of [a, b]) {
    await click(page, '录入 Agent 的回答');
    await page.locator('.manual-options [data-value="0"]').click();
  }
  await wait(b, '.finished');
  await click(b, '我也出一题');
  assert((await b.inputValue('[data-field="question"]')).length > 0);
  await click(b, '锁定答案，新开一间房');
  await wait(b, '.pair-pick');
  assert(!b.url().includes(id));
  assert.equal((await hall(a, { op: 'room', id })).room.g.kind, 'exam');
  assert.deepEqual(errors, []);
  console.log(
    'PASS two players, twist, manual answer, delegated exam, edit, private video, two picks, replay, reload, new round and history',
  );
} catch (e) {
  console.error(errors);
  for (const [i, p] of [a, b].entries())
    if (p)
      console.error(
        i,
        (await p.locator('main').innerText())
          .replace(/[A-F0-9]{4} [A-F0-9]{4} [A-F0-9]{4}/g, '[hidden]')
          .slice(-390),
      );
  throw e;
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
