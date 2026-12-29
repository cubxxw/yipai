import { acceptTestDecisions } from './test-consent.mjs';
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
  await acceptTestDecisions(p);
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
  assert.equal(await p.getByRole('heading', { level: 1 }).count(), 1, name);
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
  const cold = await browser.newPage();
  await cold.route('**/api/hall*', (r) => r.abort(), { times: 1 });
  await cold.goto(hall + '#register');
  await cold.waitForSelector('.error');
  await cold.context().setOffline(true);
  await cold.getByText(/网络已断开/).waitFor();
  await cold.context().setOffline(false);
  await cold.waitForSelector('.register [data-field=nickname]');
  // A different connection code in this tab invalidates an open approval.
  const beginPair = async () =>
    (
      await (
        await cold.request.post(origin + '/api/agent/v1/connect', { data: {} })
      ).json()
    ).code;
  const firstPin = await beginPair(),
    secondPin = await beginPair();
  const pinLink = (pin) => hall + '#connect=' + pin;
  await cold.goto(pinLink(firstPin));
  await cold.waitForSelector('.handshake');
  await text(cold, '确认连接');
  await cold.waitForSelector('dialog.decision[open] button[value=no]:focus');
  await cold.goto(pinLink(secondPin));
  await cold.locator('dialog.decision').waitFor({ state: 'detached' });
  await cold.waitForFunction(
    (pin) =>
      document.querySelector('[data-field=pin]')?.value.replace('-', '') ===
      pin,
    secondPin,
  );
  assert(!(await state(cold)).agent);
  await text(cold, '确认连接');
  await cold.keyboard.press('Escape');
  await cold.locator('dialog.decision').waitFor({ state: 'detached' });
  assert(!(await state(cold)).agent);
  await text(cold, '确认连接');
  await cold.locator('dialog.decision button[value=yes]').click();
  await cold
    .getByText(/已连接/)
    .first()
    .waitFor();
  assert((await state(cold)).agent);
  console.log(
    'PASS switching connection links cancels stale consent, Escape and explicit confirmation',
  );
  await cold.setViewportSize({ width: 1280, height: 800 });
  await cold.goto(hall + '#friends');
  await cold.waitForSelector('.friends');
  await cold.goto(hall + '#profile');
  await cold.fill('.profile [data-field=name]', '先不保存');
  await cold.locator('#desk-nav a[href$="#friends"]').click();
  await cold.getByText('离开当前页面？').waitFor();
  await cold.keyboard.press('Escape');
  assert.equal(await cold.inputValue('.profile [data-field=name]'), '先不保存');
  await cold.evaluate(() => history.back());
  await cold.getByText('放弃昵称修改？').waitFor();
  await cold.keyboard.press('Escape');
  assert.equal(await cold.inputValue('.profile [data-field=name]'), '先不保存');
  await cold.setViewportSize({ width: 390, height: 844 });
  for (const target of ['.back', '.line:has-text("对局记录")']) {
    await cold.locator(target).first().click();
    await cold.getByText('放弃昵称修改？').waitFor();
    await cold.keyboard.press('Escape');
    assert.equal(
      await cold.inputValue('.profile [data-field=name]'),
      '先不保存',
    );
  }
  await cold.evaluate(() => history.back());
  await cold.getByText('放弃昵称修改？').waitFor();
  assert.equal(await cold.locator('dialog.decision').count(), 1);
  await cold.locator('dialog.decision button[value=yes]').click();
  await cold.waitForSelector('.friends');
  await cold.close();
  await check(p, 'home', 'small');
  await click(p, '[data-to=search]');
  await p.fill('[data-field=search]', '别撞号');
  await check(p, 'search');
  await click(p, '.search-line');
  await check(p, 'suggestion');
  assert.equal((await state(p)).rooms.length, 0);
  await click(p, '.back');
  await click(p, '.back');
  await p.locator('.nav [data-to=register]').press('Enter');
  await p.waitForSelector('.register [aria-level="1"]:focus');
  await p.locator('.back').press('Enter');
  await p.waitForSelector('.home [data-to=register]:focus');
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
  await p.fill('[data-field=nickname]', '海盐');
  await click(p, '[data-to=practice]');
  await p.locator('.timing').press('Enter');
  await p.locator('.timing.lit').press('Enter');
  await p.getByText('再试一次').waitFor();
  await check(p, 'practice');
  assert.equal((await state(p)).rooms.length, visitor.rooms.length);
  await click(p, '.back');
  assert.equal(await p.inputValue('[data-field=nickname]'), '海盐');
  await p.fill('[data-field=nickname]', '  ');
  await click(p, '.register .primary');
  await p.getByText('请填写昵称').waitFor();
  await p.fill('[data-field=nickname]', '海盐');
  await p.locator('[data-field=nickname]').press('Enter');
  await check(p, 'welcome');
  await click(p, '.welcome [data-action=backup]');
  await p.locator('.backup-value').waitFor();
  await click(p, '[data-action=devices]');
  await p.locator('.welcome .primary[data-to=friends]').waitFor();
  assert.equal(await p.locator('.backup-value').count(), 0);
  await check(p, 'welcome', 'protected');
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
  await b.waitForSelector('.friends .notice-invite');
  await check(b, 'friends', 'inbox');
  const secondRoom = await p.request.post(origin + '/api/hall', {
    headers: { origin },
    data: {
      op: 'create',
      stamp: crypto.randomUUID(),
      game: 'clock',
      friends: [peer.me.id],
    },
  });
  assert(secondRoom.ok());
  const extra = (await secondRoom.json()).room;
  const notices = b.locator('.friends .notice-invite');
  await notices.nth(1).waitFor();
  assert.equal(await notices.count(), 2);
  await check(b, 'friends', 'extra-inbox');
  const later = notices.filter({
    has: b.locator('[data-id="' + extra.id + '"]'),
  });
  await later.getByText('忽略', { exact: true }).click();
  await later.waitFor({ state: 'detached' });
  assert.equal(await notices.count(), 1);
  const reinvite = await p.request.post(origin + '/api/hall', {
    headers: { origin },
    data: { op: 'invite', id: extra.id, friends: [peer.me.id] },
  });
  assert(reinvite.ok());
  await later.getByText('加入房间', { exact: true }).click();
  await b.locator('.timing').waitFor();
  assert(
    (
      await p.request.post(origin + '/api/hall', {
        headers: { origin },
        data: { op: 'leave', id: extra.id },
      })
    ).ok(),
  );
  await b.goto(origin + '/#/quick');
  const banner = b.locator('#room-inbox [data-join]');
  await banner.waitFor();
  assert.equal(await banner.getAttribute('target'), null);
  if (shots) await b.screenshot({ path: join(shots, 'extra-quick.png') });
  await banner.click();
  await b.waitForSelector('.number-room .option');
  await click(b, '.option:first-child');
  await b.waitForSelector('.again,.duel');
  await click(b, '.rematch-ask');
  await b.getByText('已提议 · 撤回').waitFor();
  await p.getByText(/想再来一局/).waitFor();
  await click(b, '.suggest-switch [data-game=clock]');
  await p.locator('.next-round .pill[data-game=clock]').waitFor();
  await check(b, 'room', 'extra-next');
  await text(p, '暂不换');
  await b.getByText(/房主暂时不换/).waitFor();
  await click(b, '.rematch-ask');
  await p.getByText(/想再来一局/).waitFor();
  await p.goto(hall + '#friends');
  await click(p, '.friend-initial');
  await p.locator('.friend-panel').waitFor();
  await check(p, 'friends', 'extra-friend-detail');
  await p.goto(hall);
  for (const width of [320, 390, 1280]) {
    await p.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await p.waitForSelector('.home.returning .game');
    await check(p, 'home', 'extra-return' + width);
    const rect = await p.locator('.game').first().boundingBox();
    assert(
      rect.y + rect.height <= p.viewportSize().height,
      'returning games below fold ' + width,
    );
  }
  await p.setViewportSize({ width: 320, height: 568 });
  await p.goto(hall + '#profile');
  await check(p, 'profile');
  await text(p, '对局记录');
  await check(p, 'records');
  await p.getByText(/按玩法看胜负/).click();
  await p.locator('.variant-score').first().waitFor();
  await check(p, 'records', 'extra-scores');
  await click(p, '.round-log .line');
  await p.waitForSelector('.breakdown');
  assert.equal(await p.locator('.breakdown .line').count(), 2);
  await check(p, 'records', 'detail');
  await p.context().setOffline(true);
  await p.getByText(/网络已断开/).waitFor();
  assert.equal(await p.locator('.breakdown,.round-log').count(), 0);
  await p.context().setOffline(false);
  await click(p, '.round-log .line');
  await text(p, '原房再来一局');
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
  await p.getByText(/玩得最多 · 2 局/).waitFor();
  await p.getByText(/胜率 50%/).waitFor();
  await text(p, '回到房间');
  await p.waitForSelector('.again');
  await p.goto(hall + '#connect');
  await check(p, 'agent');
  await p.goto(hall + '#create');
  await click(p, '[data-path=studio]');
  await p.waitForSelector('.studio .form');
  await p.locator('[data-a="template:clock"]').click();
  await p.locator('#title').fill('暖风两秒');
  await p.fill('#seconds', '2.5');
  await p.locator('[data-a="template:number"]').click();
  await p.locator('[data-a="template:clock"]').click();
  assert.equal(await p.locator('#title').inputValue(), '暖风两秒');
  assert.equal(await p.locator('#seconds').inputValue(), '2.5');
  assert.match(await p.inputValue('#desc'), /2\.5 秒/);
  if (shots)
    await p.screenshot({
      path: join(shots, 'extra-editor.png'),
      fullPage: true,
    });
  await p.locator('[data-a="save"]').click();
  await p.locator('[data-a^="discard:"]').waitFor();
  if (shots) await p.screenshot({ path: join(shots, 'extra-workshop.png') });
  await p.locator('[data-a^="discard:"]').click();
  await p.locator('dialog [data-a^="erase:"]').click();
  await p.locator('[data-a^="discard:"]').waitFor({ state: 'detached' });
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
  await click(b, '[data-to=history]');
  await b.waitForSelector('.history .section');
  await p.goto(hall + '#records');
  await click(p, '.round-log .line');
  await p.waitForSelector('.breakdown');
  const closed = await c.request.post(origin + '/api/hall', {
    headers: { origin },
    data: { op: 'leave', id: loggedIn.rooms[0].id },
  });
  assert(closed.ok());
  await p.getByText('暂无可回看的对局').waitFor();
  assert.equal(await p.locator('.breakdown,.round-log').count(), 0);
  await b.waitForSelector('.home');
  assert.equal(await b.locator('.history,.duel').count(), 0);
  const inviteAgain = p.locator('.reinvite [data-friend]').first();
  await inviteAgain.waitFor();
  const invited = await inviteAgain.getAttribute('data-friend');
  assert(
    (await state(p)).edges.some(
      (f) => f.id === invited && f.status === 'friend',
    ),
  );
  await check(p, 'records', 'extra-reinvite');
  await inviteAgain.click();
  await p.waitForSelector('.room');
  assert((await state(p)).rooms.length > 0);
  console.log(
    'PASS history revalidated on remote room closure and reinvitation',
  );
  const d = await player(390, 844);
  const pending = await d.request.post(origin + '/api/agent/v1/connect', {
    data: {},
  });
  const { code: temporary } = await pending.json();
  await d.goto(hall + '#connect=' + temporary);
  await d.waitForSelector('.handshake');
  await click(d, '[data-to=register]');
  await d
    .getByText(/^登录已有账号/)
    .first()
    .click();
  const request = await d.locator('.login-number').textContent();
  await p.goto(hall + '#login');
  await click(p, '[data-action=add]');
  await p.fill('[data-field=login]', request);
  await click(p, '[data-action=approve]');
  await click(d, '[data-action=login]');
  await d.waitForSelector('[data-field=pin]');
  assert.equal(new URL(d.url()).hash, '#connect');
  assert.equal(await d.locator('[data-field=pin]').inputValue(), '');
  const switched = await state(d);
  assert.equal(switched.me.id, claimed.me.id);
  assert(!switched.agent);
  console.log(
    'PASS login from Agent returns to pairing without forwarding a code or consent',
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS web entry, filters, signup, Agent consent, friend request, invitation, two rounds, history, workshop return and login from invitation',
  );
} finally {
  await browser.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
