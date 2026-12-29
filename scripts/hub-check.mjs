// Run after npm run build. All players, rooms and login sessions are disposable.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';

const dir = mkdtempSync(join(tmpdir(), 'yipai-hub-'));
const shots = process.env.YIPAI_HUB_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = platform({ dir, port: 54917, localOnly: true });
const origin = await server.start(),
  hall = origin + '/mini.html';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const errors = [];
async function player(width, height) {
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: width < 600,
    hasTouch: width < 600,
  });
  p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => errors.push(e.name));
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.type());
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status());
  });
  p.on('dialog', (d) => d.accept());
  await p.goto(origin);
  await p.waitForSelector('.home .game');
  assert.equal(p.url(), hall);
  return p;
}
const click = (p, s) => p.locator(s).first().click();
const text = (p, t) => p.getByText(t, { exact: true }).first().click();
const state = async (p) => (await p.request.get(origin + '/api/hall')).json();
async function check(p, screen, name = screen) {
  await p.waitForSelector('.shell.' + screen);
  assert.match(await p.title(), /一拍/);
  await p.evaluate(() => document.fonts.ready);
  const result = await p.evaluate(() => {
    const controls = [...document.querySelectorAll('main [role=button]')];
    return {
      fits: document.documentElement.scrollWidth <= innerWidth,
      ready:
        !!document.querySelector('main')?.innerText.trim() &&
        !document.querySelector(
          '.error,vite-error-overlay,webpack-dev-server-client-overlay',
        ),
      small: controls
        .filter((n) => {
          const { width, height } = n.getBoundingClientRect();
          return height && (width < 43.99 || height < 43.99);
        })
        .map((n) => n.className),
    };
  });
  assert.deepEqual(result, { fits: true, ready: true, small: [] }, name);
  if (shots)
    await p.screenshot({
      path: join(shots, name + '.png'),
      animations: 'disabled',
      maskColor: '#213655',
      mask: [
        p.locator(
          '.self-code,.login-number,.backup-value,.code,.pass-qr,[data-field=pin],.friends .heading .with-icon',
        ),
      ],
    });
}
try {
  const p = await player(320, 568),
    b = await player(390, 844);
  await check(p, 'home', 'small');
  await click(p, '[data-shelf=duo]');
  assert.equal(await p.locator('.game').count(), 3);
  await click(p, '[data-shelf=week]');
  assert.equal(await p.locator('.game').count(), 0);
  assert.equal(await p.locator('.sport').count(), 4);
  await click(p, '[data-shelf=all]');
  await click(p, '[data-to=create]');
  await check(p, 'create');
  await click(p, '[data-game=custom]');
  await check(p, 'custom');
  await click(p, '.back');
  await click(p, '[data-game=metric]');
  await check(p, 'metric');
  await click(p, '.back');
  await click(p, '.back');
  const visitor = await state(p);
  await click(p, '[data-to=register]');
  await check(p, 'register');
  await p.fill('[data-field=nickname]', '  ');
  await click(p, '.register .primary');
  await p.getByText('请填写昵称').waitFor();
  await p.fill('[data-field=nickname]', '海盐');
  await p.locator('[data-field=nickname]').press('Enter');
  await check(p, 'welcome');
  const claimed = await state(p);
  assert(
    claimed.me.id === visitor.me.id &&
      !claimed.guest &&
      claimed.me.name === '海盐',
  );
  await click(p, '[data-to=friends]');
  await check(p, 'friends');
  const pair = await b.request.post(origin + '/api/agent/v1/connect', {
    data: {},
  });
  const { code } = await pair.json();
  await b.goto(hall + '#connect=' + code);
  await b.waitForSelector('.handshake');
  assert.equal(new URL(b.url()).hash, '#connect');
  await click(b, '[data-to=register]');
  await b.fill('[data-field=nickname]', '小岛');
  await click(b, '.register .primary');
  await b.waitForSelector('.welcome');
  await text(b, '继续连接 Agent');
  await b.waitForSelector('.handshake');
  assert(!(await state(b)).agent);
  await text(b, '确认连接');
  await b
    .getByText(/已连接/)
    .first()
    .waitFor();
  const peer = await state(b);
  assert(peer.agent && !peer.social);
  await p.fill('[data-field=friend]', peer.me.code);
  await text(p, '发申请');
  await p.getByText('已申请').waitFor();
  await b.goto(hall + '#friends');
  await text(b, '接受');
  await b.waitForSelector('.friend-initial');
  await p.reload();
  await text(p, '一起玩');
  await p.waitForSelector('.code');
  await click(p, '[data-game=number]');
  await click(p, '.option:last-child');
  await b.goto(hall);
  await text(b, '加入房间');
  await click(b, '.option:first-child');
  await b.waitForSelector('.again,.duel');
  await p.goto(hall + '#profile');
  await check(p, 'profile');
  await text(p, '对局记录');
  await check(p, 'records');
  await click(p, '.round-log .line');
  await p.waitForSelector('.breakdown');
  assert.equal(await p.locator('.breakdown .line').count(), 2);
  await check(p, 'records', 'detail');
  await text(p, '回到房间');
  await p.waitForSelector('.again');
  await click(p, '.again .primary');
  await click(p, '.option:first-child');
  await b.waitForSelector('.number-room .option');
  await click(b, '.option:first-child');
  await b.waitForSelector('.duel');
  await p.goto(hall + '#records');
  await p.waitForSelector('.round-log');
  assert.equal(await p.locator('.round-log').count(), 2);
  await p.setViewportSize({ width: 390, height: 844 });
  await click(p, '.round-log .line');
  await p.waitForSelector('.breakdown');
  await check(p, 'records', 'history');
  await p.goto(hall + '#connect');
  await check(p, 'agent');
  await p.goto(hall + '#create');
  await click(p, '[data-path=studio]');
  await p.waitForSelector('#idea, .studio');
  await p.locator('.logo').click();
  await p.waitForSelector('.home');
  assert.equal((await state(p)).me.id, claimed.me.id);
  const c = await player(390, 844);
  const r = await b.request.post(origin + '/api/hall', {
    headers: { origin },
    data: { op: 'create', stamp: crypto.randomUUID() },
  });
  const { room } = await r.json();
  await c.goto(hall + '#invite=' + room.code);
  await text(c, '用已有账号加入');
  await click(c, '[data-action=request]');
  const digits = await c.locator('.login-number').textContent();
  await p.goto(hall + '#login');
  await click(p, '[data-action=add]');
  await p.fill('[data-field=login]', digits);
  await click(p, '[data-action=approve]');
  await click(c, '[data-action=login]');
  await c.waitForSelector('.preview');
  const loggedIn = await state(c);
  assert.equal(loggedIn.me.id, claimed.me.id);
  assert(!loggedIn.rooms.some((x) => x.id === room.id));
  assert.deepEqual(errors, []);
  console.log(
    'PASS web entry, filters, signup, Agent consent, friend request, invitation, two rounds, history, workshop return and login from invitation',
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
