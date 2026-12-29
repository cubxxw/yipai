// A real MCP client and two independent, sandboxed widget consumers. Stub
// only Muse's widget storage and clipboard, never the table or network.
import { createServer } from 'node:http';
import { platform } from '../server.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const live = process.argv.includes('--live'),
  dir = mkdtempSync(join(tmpdir(), 'ypcards-'));
const out = 'shots/table-check' + (live ? '-live' : '');
mkdirSync(out, { recursive: true });
const app = live ? null : platform({ port: 54967, dir, localOnly: true });
const origin = live ? 'https://yipai.roamorrow.com' : await app.start();
const host = createServer((_, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<!DOCTYPE html><body style="margin:0"></body>');
});
await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
const client = new Client({ name: 'table-check', version: '1' });
const errors = [];
const role = (p, name) =>
  p.getByRole('button', { name, exact: typeof name === 'string' });
async function view(p, name) {
  await p.locator('#yp').waitFor();
  const info = await p
    .locator('#yp')
    .evaluate((el) => [
      el.scrollWidth - el.clientWidth,
      Array.from(el.querySelectorAll('button')).filter(
        (b) => b.offsetHeight < 44 || b.offsetWidth < 44,
      ).length,
    ]);
  assert.deepEqual(info, [0, 0], name);
  if (!live)
    await p.locator('#yp').screenshot({ path: out + '/' + name + '.png' });
}
try {
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + '/api/mcp')),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name),
    ['yipai_table', 'yipai_discover'],
  );
  const { contents } = await client.readResource({
    uri: tools[0]._meta.ui.resourceUri,
  });
  const call = async (args) =>
    (await client.callTool({ name: 'yipai_table', arguments: args }))
      .structuredContent;
  const start = await call({});
  assert.equal(start.phase, 'start');
  const fragment = await (await fetch(start.widget)).text();
  assert(!fragment.includes('postMessage'));
  const page = async (width) => {
    const p = await browser.newPage({
      viewport: { width, height: 780 },
      deviceScaleFactor: width === 360 ? 1 : 2,
    });
    p.on('pageerror', (e) => {
      errors.push(e.name);
      console.log(e.name, e.message.slice(0, 90));
    });
    p.setDefaultTimeout(15000);
    await p.addInitScript(() => {
      let saved = {};
      window.hatchWidget = {
        getState: async () => saved,
        setState: async (val) => (saved = val),
      };
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
      });
    });
    await p.goto('http://127.0.0.1:' + host.address().port + '/');
    return p;
  };
  const a = await page(318),
    b = await page(360);
  const render = async (p, code = '') =>
    p.setContent(
      fragment.replace('data-invite=""', 'data-invite="' + code + '"'),
    );
  await render(a);
  await role(a, '选 5').waitFor();
  await view(a, 'start');
  await role(a, '选 5').click();
  await role(a, '复制邀请给 Muse').waitFor();
  await view(a, 'invite');
  await role(a, '复制邀请给 Muse').click();
  await a.getByText('已复制', { exact: false }).waitFor();
  const invite = await a.evaluate(() => window.copied.split('#invite=').at(-1));
  assert(/^[A-F0-9]{12}$/.test(invite));
  assert(
    await a.evaluate(
      () =>
        window.copied.includes('回「接局」') &&
        window.copied.includes('/muse-play.md'),
    ),
  );
  assert(
    !(await a.evaluate(
      () =>
        window.copied.includes('选了') || window.copied.includes('tableSeat'),
    )),
  );
  const next = await call({ invite });
  assert.equal(next.phase, 'join');
  assert.equal(next.chat, origin + '/muse-play.md');
  const guide = await (await fetch(next.chat)).text();
  assert(
    guide.includes('回「接局」') && guide.includes('重新附上「查看结果」'),
  );
  await render(a);
  await role(a, '复制邀请给 Muse').waitFor();
  console.log(
    'PASS original HTML card, cross-origin fetch, copy, seat restoration and MCP preview',
  );
  await b.evaluate(
    ({ text, next }) => {
      const f = document.createElement('iframe');
      f.sandbox = 'allow-scripts';
      f.style = 'width:100%;height:670px;border:none';
      window.addEventListener('message', (e) => {
        if (e.source !== f.contentWindow) return;
        const send = (x) => e.source.postMessage({ jsonrpc: '2.0', ...x }, '*');
        if (e.data.method === 'ui/initialize')
          send({
            id: e.data.id,
            result: {
              protocolVersion: '2026-01-26',
              hostCapabilities: {},
              hostInfo: { name: 'test', version: '1' },
            },
          });
        if (e.data.method === 'ui/notifications/initialized')
          send({
            method: 'ui/notifications/tool-result',
            params: { structuredContent: next },
          });
      });
      f.srcdoc = text;
      document.body.append(f);
    },
    { text: contents[0].text, next },
  );
  const frame = b.frameLocator('iframe');
  await role(frame, '选 5 并加入').waitFor();
  await view(frame, 'join');
  await role(frame, '选 5 并加入').click();
  await frame.getByText('都撞号了，平局').waitFor();
  await role(a, '再来一局').waitFor();
  await view(a, 'tie');
  await role(frame, /^加.+为好友$/).click();
  await role(a, '接受好友').waitFor();
  await view(a, 'request');
  await role(a, '接受好友').click();
  await frame.getByText(/已是好友/).waitFor();
  await role(a, '再来一局').click();
  await role(a, '选 3').click();
  await role(frame, '选 5').click();
  await frame.getByText(/你领先 2 分/).waitFor();
  await a.getByText(/你落后 2 分/).waitFor();
  await view(a, 'loss');
  await view(frame, 'win');
  console.log(
    'PASS sandboxed MCP Apps resource, blind draw, request, consent, rematch, opposing scores',
  );
  await role(a, '结束房间').click();
  await role(a, '确认结束房间').click();
  await a.getByText('已退出').waitFor();
  await frame.getByText(/已关闭/).waitFor();
  const p = await browser.newPage({ viewport: { width: 320, height: 700 } });
  await p.goto(origin + '/muse');
  await p.getByRole('textbox').first().fill('not-an-invite');
  await role(p, '复制接局指令').click();
  await p.getByText(/请粘贴完整/).waitFor();
  await p.getByRole('textbox').first().fill('');
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= 320));
  if (!live) await p.screenshot({ path: out + '/guide.png', fullPage: true });
  const blocked = await page(320);
  await blocked.setContent(
    '<meta http-equiv="Content-Security-Policy" content="connect-src &apos;none&apos;">' +
      fragment,
  );
  await role(blocked, '复制聊天指令').click();
  assert(await blocked.evaluate(() => window.copied.includes('/muse-play.md')));
  if (!live)
    await blocked.locator('#yp').screenshot({ path: out + '/restricted.png' });
  const noCopy = await page(320);
  await noCopy.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new Error('denied');
    };
  });
  await noCopy.setContent(
    '<meta http-equiv="Content-Security-Policy" content="connect-src &apos;none&apos;">' +
      fragment.replace('data-invite=""', 'data-invite="' + invite + '"'),
  );
  await role(noCopy, '复制聊天指令').click();
  const manual = await noCopy.locator('textarea').inputValue();
  assert(manual.includes(invite) && !manual.includes('tableSeat'));
  console.log(
    'PASS private reply handoff, blocked clipboard and exact room selection',
  );
  assert.deepEqual(errors, []);
  console.log(
    'PASS closed room, invalid invitation, guide at 320px and zero widget errors',
  );
} finally {
  host.close();
  await client.close();
  await browser.close();
  app?.close();
  rmSync(dir, { recursive: true, force: true });
}
