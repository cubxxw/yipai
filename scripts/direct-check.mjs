import { acceptTestDecisions } from './test-consent.mjs';
// Two fresh browser profiles. Only the two temporary players interact, even
// with --live. No screenshots of codes, links, account panels or QR images.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';
const live = process.argv.includes('--live');
const root = mkdtempSync(join(tmpdir(), 'yipai-direct-'));
const app = live ? null : platform({ port: 54894, dir: root, localOnly: true });
const origin = live ? 'https://yipai.roamorrow.com' : await app.start();
const base = origin + '/mini.html';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const errors = [];
const out = live ? 'shots/direct-live' : 'shots/direct-check';
mkdirSync(out, { recursive: true });
async function player(name, width, height) {
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  p.setDefaultTimeout(30000);
  p.on('pageerror', (err) => errors.push(err.name));
  p.on('dialog', (d) => d.accept());
  await acceptTestDecisions(p);
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  const res = await p.request.get(origin + '/api/hall');
  const guest = await res.json();
  assert(
    guest.rooms.length === 0 && guest.edges.length === 0 && !guest.agent,
    'a clean guest is required',
  );
  await api(p, 'profile', { name, avatar: 1 });
  return p;
}
async function api(p, op, b = {}, status = 200) {
  const r = await p.request.post(origin + '/api/hall', {
    headers: { Origin: origin },
    data: { op, ...b },
  });
  assert.equal(r.status(), status, op);
  return r.json();
}
const text = (p, label) => p.getByText(label, { exact: true }).first();
const tap = (p, label) => text(p, label).click();
const ready = (p, label) => text(p, label).waitFor();
const pick = (p, v) =>
  p
    .locator('.option[data-value="' + v + '"]')
    .first()
    .click();
async function snap(p, name) {
  assert.equal(
    await p
      .locator('.pass-qr,.code,.login-number,.backup-value,[data-field=pin]')
      .count(),
    0,
  );
  await p.evaluate(async () => {
    await document.fonts.ready;
    const pics = [...document.querySelectorAll('wx-image')]
      .map(
        (el) =>
          getComputedStyle(el).backgroundImage.match(/url\("(.*?)"\)/)?.[1],
      )
      .filter(Boolean);
    await Promise.all(
      pics.map((src) => {
        const i = new Image();
        i.src = src;
        return i.decode();
      }),
    );
  });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({
    path: join(out, name + '.png'),
    fullPage: true,
    animations: 'disabled',
  });
}
let a, b, room, link;
try {
  a = await player('阿夏', 390, 844);
  b = await player('小北', 320, 640);
  await a.goto(base + '#play=number');
  await a.locator('.trial .option').first().waitFor();
  assert.equal((await api(a, 'home')).rooms.length, 0);
  await snap(a, 'start');
  await pick(a, 5);
  await ready(a, '挑战朋友');
  room = new URL(a.url()).hash.split('room=')[1];
  assert(room);
  await tap(a, '复制链接');
  const invite = await a.evaluate(() => window.copied);
  assert(invite.startsWith(base + '#invite='));
  await b.goto(invite);
  await ready(b, '选好不能改');
  assert.equal((await api(b, 'home')).rooms.length, 0);
  await snap(b, 'preview');
  assert.equal(await b.getByText(/选了 5/).count(), 0);
  await b.getByRole('button', { name: '选 5 并加入房间' }).click();
  await ready(a, '本局结果');
  await ready(b, '本局结果');
  assert.equal(await a.locator('.reading').first().innerText(), '0 分');
  await snap(a, 'tie');
  await tap(a, '加好友');
  await ready(a, '已申请');
  await ready(b, '接受好友');
  assert.equal((await api(b, 'home')).edges[0].status, 'pending');
  await tap(b, '接受好友');
  await b.locator('.peer-quick').waitFor({ state: 'detached' });
  await a.locator('.friend-confirm').waitFor();
  assert.equal(
    (await b.locator('.friend-confirm').innerText()).trim(),
    '你和阿夏已是好友',
  );
  assert.equal(
    (await a.locator('.friend-confirm').innerText()).trim(),
    '你和小北已是好友',
  );
  await snap(a, 'friends');
  let peer = (await api(a, 'home')).edges[0];
  assert.equal(peer.status, 'friend');
  await tap(a, '再来一局');
  await pick(a, 3);
  await pick(b, 5);
  await ready(a, '本局结果');
  await ready(b, '本局结果');
  await b.getByText(/此前的对局 · 1 局/).waitFor();
  await snap(b, 'win');
  console.log(
    'PASS public trial, private room, blind picks, draw, mutual consent and rematch',
  );
  await api(a, 'friend', { id: peer.id, remove: true });
  await a.goto(base + '#friends');
  await tap(a, '我的好友卡');
  await a.locator('.pass-qr').waitFor();
  assert(
    await a
      .locator('.pass-qr')
      .evaluate((el) => el.style.backgroundImage.includes('data:image/png')),
  );
  await tap(a, '复制好友链接');
  link = await a.evaluate(() => window.copied);
  assert(link.startsWith(base + '#friend='));
  const card = link.split('#friend=')[1];
  assert.match(card, /^[a-f0-9]{32}$/);
  await b.goto(link);
  await ready(b, '发送好友申请');
  assert.equal((await api(a, 'home')).edges.length, 0);
  await snap(b, 'contact');
  await tap(b, '发送好友申请');
  await ready(b, '查看我的朋友');
  await tap(a, '收回好友卡');
  await ready(a, '接受');
  await api(b, 'see-friend', { card }, 404);
  await api(b, 'ask-friend', { card }, 404);
  await tap(a, '接受');
  await ready(a, '一起玩');
  assert.equal((await api(b, 'home')).edges[0].status, 'friend');
  await api(a, 'friend', { id: peer.id, remove: true });
  console.log(
    'PASS friend card, nickname preview, QR, revoke, stale rejection, retained pending request',
  );
  if (!live) {
    const r = await a.request.post(origin + '/api/agent/v1/connect', {
      data: {},
    });
    const { code } = await r.json();
    await b.goto(base + '#connect=' + code);
    await ready(b, '确认连接');
    await b.locator('.handshake').waitFor();
    assert.equal(new URL(b.url()).hash, '#connect');
    assert(
      (await b.locator('[data-field=pin]').inputValue()).replace('-', '') ===
        code,
    );
    assert.equal((await api(b, 'home')).agent, null);
    await tap(b, '确认连接');
    await b
      .getByText(/已连接/)
      .first()
      .waitFor();
    assert.equal((await api(b, 'home')).social, false);
    await api(a, 'confirm-device', { code }, 400);
    console.log(
      'PASS paired only after confirmation, transient code removed, single-use, no social grant',
    );
  }
  assert.deepEqual(errors, []);
} finally {
  if (a && live) {
    const state = await api(a, 'home');
    if (link)
      await api(a, 'withdraw-card', { card: link.split('#friend=')[1] });
    const other = b && (await api(b, 'home')).me.id;
    for (const peer of state.edges)
      if (other && other === peer.id)
        await api(a, 'friend', { id: other, remove: true });
    if (room && state.rooms.some((r) => r.id === room))
      await api(a, 'leave', { id: room });
    const clean = await api(a, 'home');
    assert.equal(clean.rooms.length + clean.edges.length, 0);
    console.log('PASS temporary room and test connection closed');
  }
  app?.close();
  await browser.close();
  rmSync(root, { recursive: true, force: true });
}
