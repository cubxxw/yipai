import { acceptTestDecisions } from './test-consent.mjs';
// A phone-size guest plays against a desktop player, then a new browser
// signs in as the desktop player. Only temporary test data in a disposable Chrome profile.
import { chromium } from 'playwright-core';
import { platform } from '../server.mjs';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = mkdtempSync(join(tmpdir(), 'login-browser-'));
const server = platform({ port: 54876, dir, localOnly: true });
const base = (await server.start()) + '/mini.html';
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const out = process.env.YIPAI_HALL_SHOTS || 'shots/login';
mkdirSync(out, { recursive: true });
const errors = [];
let savedProfile;
async function page(width, height, persist = false) {
  const options = {
    viewport: { width, height },
    isMobile: width < 600,
    hasTouch: width < 600,
  };
  let p;
  if (persist) {
    savedProfile = await chromium.launchPersistentContext(join(dir, 'chrome'), {
      ...options,
      channel: process.env.CHROME_CHANNEL || 'chrome',
    });
    p = savedProfile.pages()[0] || (await savedProfile.newPage());
  } else p = await browser.newPage(options);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => d.accept());
  await acceptTestDecisions(p);
  p.setDefaultTimeout(10000);
  return p;
}
const action = (p, name) => p.locator('[data-action="' + name + '"]').click();
const tap = (p, name) => p.getByText(name, { exact: true }).click();
async function snap(p, name) {
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.equal(await p.locator('.login-number,.backup-value,.code').count(), 0);
  await p.screenshot({
    animations: 'disabled',
    path: join(out, name + '.png'),
    fullPage: true,
  });
}
async function devices(p) {
  await tap(p, '我的');
  await tap(p, '登录与同步');
  await p.locator('[data-action=add]').waitFor();
}
try {
  const a = await page(1366, 900),
    b = await page(375, 667);
  let c = await page(390, 844, true);
  await a.goto(base + '#connect');
  await tap(a, '去大厅玩一局');
  await a.locator('[data-game=number]').click();
  await a.locator('.suggestion .primary').click();
  await a.locator('[data-to=invite]').first().click();
  const invite = await a.locator('.code').innerText();
  await a.locator('.back').click();
  await b.goto(base);
  await tap(b, '输码加入');
  await b.locator('[data-field=code]').fill(invite);
  await b.getByText(/只有独选才得分/).waitFor();
  await snap(b, 'invite');
  await tap(b, '先加入，稍后选牌');
  await tap(b, '3');
  await a
    .locator('.stage')
    .getByText(/1 \/ 2 已玩/)
    .waitFor();
  assert.equal(await a.getByText('选了 3').count(), 0);
  await tap(a, '5');
  await a.locator('.stage').getByText('你领先 2 分').waitFor();
  await b.locator('.stage').getByText('你落后 2 分').waitFor();
  await snap(b, 'score');
  await tap(a, '再来一局');
  await b.getByText('第 2 局').waitFor();
  await tap(a, '1');
  await tap(b, '1');
  await a.locator('.stage').getByText('都撞号了，平局').waitFor();
  await snap(a, 'tie');
  await a.locator('.back').click();
  await devices(a);
  await c.goto(base + '#login');
  await c.locator('[data-action=request]').waitFor();
  await snap(c, 'account');
  await action(c, 'request');
  const code = await c.locator('.login-number').textContent();
  await action(a, 'add');
  await a.locator('[data-field=login]').fill(code);
  await action(a, 'approve');
  await a.getByText('请回到新设备').waitFor();
  await action(c, 'login');
  await c.getByText('回到房间').waitFor();
  console.log('Login complete. Restarting the temporary Chrome profile.');
  // Navigate away to stop polling. Closing the last page separately can race
  // Chrome's persistent-context shutdown before Playwright receives the event.
  await c.goto('about:blank');
  await savedProfile.close();
  console.log('Temporary profile closed.');
  c = await page(390, 844, true);
  await c.goto(base);
  console.log('Browser relaunched. Checking the original room.');
  await tap(c, '回到房间');
  await c.locator('.stage').getByText('都撞号了，平局').waitFor();
  await c.getByText(/此前的对局/).click();
  await c.getByText('第 1 局 · 别撞号').waitFor();
  await c.locator('.back').click();
  await c.locator('.back').click();
  await devices(c);
  await a.locator('[data-action=revoke]').waitFor();
  assert.equal(await a.locator('[data-action=withdraw]').count(), 0);
  console.log(
    'PASS original device replaced the pending approval with the active session',
  );
  await a.locator('[data-action=editName]').first().click();
  await a.locator('[data-field=deviceName]').fill('书房电脑');
  await action(a, 'rename');
  await a.locator('.device-name').filter({ hasText: '书房电脑' }).waitFor();
  await c.locator('.device-name').filter({ hasText: '书房电脑' }).waitFor();
  await snap(a, 'two-devices');
  await a.locator('.back').click();
  await a.locator('[data-field=name]').fill('小桥');
  await tap(a, '保存');
  await a.getByText(/好友码/).waitFor();
  await c.getByText('小桥', { exact: true }).waitFor();
  console.log('PASS live device and player rename without navigation');
  await action(c, 'logout');
  await c.getByText('开房间', { exact: true }).waitFor();
  await a.reload();
  // Profile now has a stable URL. Verify the saved name before returning home.
  await a.waitForSelector('.profile [data-field=name]');
  assert.equal(await a.locator('[data-field=name]').inputValue(), '小桥');
  await a.locator('.back').click();
  await a.getByText('回到房间').waitFor();
  console.log('Signed out the second browser. Checking recovery.');
  await devices(a);
  await action(a, 'backup');
  const backup = await a.locator('.backup-value').textContent();
  await action(a, 'devices');
  await a.locator('.back').click();
  await a.locator('.back').click();
  await devices(c);
  await action(c, 'restore');
  const field = c.locator('[data-field=backup]');
  assert.equal(await field.getAttribute('type'), 'password');
  await field.fill(backup);
  await action(c, 'recover');
  const replace = c.locator('dialog.replacement[open] button[value=yes]');
  await replace.waitFor();
  assert.equal(
    (await (await c.request.get(new URL('/api/hall', base).href)).json())
      .needsBackup,
    true,
  );
  for (const [width, height] of [
    [320, 640],
    [1280, 800],
    [390, 844],
  ]) {
    await c.setViewportSize({ width, height });
    assert.ok(
      await replace.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return (
          top >= 0 &&
          top + height <= innerHeight &&
          left >= 0 &&
          left + width <= innerWidth &&
          document.elementFromPoint(left + width / 2, top + height / 2) === el
        );
      }),
    );
    await c.screenshot({
      animations: 'disabled',
      mask: [
        c.locator(
          '.self-code,.code,.login-number,.backup-value,[data-field=pin],.pass-qr,.friends .heading .with-icon',
        ),
      ],
      path: join(out, 'recovered' + width + '.png'),
    });
  }
  await c.locator('dialog.replacement [value=no]').click();
  await c.locator('.backup-link').waitFor();
  await c.reload();
  await c.locator('.backup-link').waitFor();
  await snap(c, 'extra-reminder');
  await c.locator('.backup-link').click();
  await action(c, 'backup');
  await c.locator('.backup-value').waitFor();
  assert.equal(
    (await (await c.request.get(new URL('/api/hall', base).href)).json())
      .needsBackup,
    true,
  );
  assert(
    (await c.locator('.backup-value').textContent()) !== backup,
    'recovery code must rotate',
  );
  await action(c, 'devices');
  await c.locator('[data-action=backup]').waitFor();
  assert.equal(
    (await (await c.request.get(new URL('/api/hall', base).href)).json())
      .needsBackup,
    false,
  );
  await c.locator('.back').click();
  await c.getByText('回到房间').waitFor();
  assert.equal(await c.locator('.backup-link').count(), 0);
  await a.getByText('开房间', { exact: true }).waitFor();
  await b.reload();
  await b.locator('.stage').getByText('都撞号了，平局').waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS browser invite, 2 rounds, cross-device login, history, profile sync, Chrome restart, sign-out and recovery.',
  );
} finally {
  await Promise.all([savedProfile?.close(), browser.close()]);
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
