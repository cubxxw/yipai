// Real Chrome for the one-time grant, then a local reader and private delivery fixture.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';
const dir = mkdtempSync(join(tmpdir(), 'yipai-routine-'));
let now = new Date(2026, 11, 28, 19, 31).getTime();
const platformTest = platform({
  port: 54838,
  dir,
  now: () => now,
  localOnly: true,
});
const url = await platformTest.start();
const browser = await chromium.launch({ channel: 'chrome' });
const env = {
  PATH: process.env.PATH,
  YIPAI_URL: url,
  YIPAI_AGENT_DIR: dir,
  YIPAI_READER: join(dir, 'reader'),
  YIPAI_DELIVER: join(dir, 'deliver'),
  TEST_DIR: dir,
};
function bridge(op, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['mcp.mjs', op], {
      env,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.once('error', reject);
    child.once('exit', (code) =>
      code ? reject(Error('bridge failed')) : resolve(output),
    );
    child.stdin.end(input);
  });
}
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const peer = await browser.newPage();
async function post(p, path, data) {
  const res = await p.request.post(url + '/api/' + path, {
    headers: { origin: url },
    data,
  });
  assert.equal(res.status(), 200, path);
  return res.json();
}
const act = (a) =>
  page
    .locator('[data-a="' + a + '"]')
    .first()
    .click();
try {
  mkdirSync('shots', { recursive: true });
  for (const p of [page, peer]) await p.request.get(url + '/api/boot');
  await post(page, 'profile', { name: '小北', avatar: 2 });
  await post(peer, 'profile', { name: '阿夏', avatar: 1 });
  const { token } = await post(page, 'pair', { name: '小溪' });
  await bridge('pair', token);
  const { id } = await post(page, 'race/create', {
    kind: 'walk',
    stamp: 'walk',
  });
  const { access } = await post(page, 'race/link', { id });
  await post(peer, 'race/join', { id, access });
  await post(peer, 'race/record', { id, day: '2026-12-28', value: 42 });
  await page.goto(url + '/#/race/' + id);
  await act('race-plan');
  await act('race-track');
  await page.locator('[data-a=race-task]').waitFor();
  await snapView(page, 'grant');
  await act('close');
  const state = await page.context().storageState();
  await peer.close();
  await page.close();
  writeFileSync(
    env.YIPAI_READER,
    `#!/usr/bin/env node
const data=JSON.parse(require("fs").readFileSync(0,'utf8'));
const {id,kind,unit,days}=data.jobs[0];
console.log(JSON.stringify({readings:[{id,kind,unit,day:days[0],asOf:${JSON.stringify(new Date(now).toISOString())},value:43}]}));
`,
    { mode: 0o700 },
  );
  writeFileSync(
    env.YIPAI_DELIVER,
    `#!/usr/bin/env node
const fs=require('fs');
fs.appendFileSync(process.env.TEST_DIR+'/inbox',fs.readFileSync(0,'utf8'));
`,
    { mode: 0o700 },
  );
  assert.deepEqual(JSON.parse(await bridge('once')).outcomes, ['written']);
  now = new Date(2026, 11, 28, 20, 1).getTime();
  platformTest.tick();
  assert.equal(JSON.parse(await bridge('once')).sent, 1);
  assert.equal(JSON.parse(await bridge('once')).sent, 0);
  const report = JSON.parse(readFileSync(join(dir, 'inbox'), 'utf8'));
  assert.match(report.text, /领先 1 分钟/);
  const view = await browser.newPage({
    viewport: { width: 390, height: 844 },
    storageState: state,
  });
  await view.goto(url + '/#/race/' + id);
  await view
    .getByText(/上次报分/)
    .first()
    .waitFor();
  await snapView(view, 'synced');
  await view.locator('[data-a=race-plan]').click();
  await snapView(view, 'status');
  console.log(
    'PASS agent-only record + delivery, no duplicate; grant and sync UI',
  );
} finally {
  await browser.close();
  platformTest.close();
  rmSync(dir, { recursive: true, force: true });
}
async function snapView(p, key) {
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({ path: 'shots/auto-' + key + '.png' });
}
