import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { platform } from '../server.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('private table isolates each seat, seals retries, and keeps rematch and consent independent', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-table-'));
  const start = () => platform({ port: 54965, localOnly: true, dir });
  let app = start();
  const base = await app.start();
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const fresh = () => randomBytes(32).toString('hex');
  const a = fresh(),
    b = fresh(),
    c = fresh();
  async function call(auth, op, data = {}, status = 200, extra = {}) {
    const res = await fetch(base + '/api/table', {
      method: 'POST',
      headers: {
        Connection: 'close',
        Origin: 'https://sandbox.example',
        'Content-Type': 'application/json',
        Authorization: 'Table ' + auth,
        ...extra,
      },
      body: JSON.stringify({ op, ...data }),
    });
    const j = await res.json();
    assert.equal(res.status, status, op + ' ' + (j.error || ''));
    assert.equal(res.headers.get('set-cookie'), null);
    if (status === 200)
      assert.equal(res.headers.get('access-control-allow-origin'), '*');
    return j;
  }
  const options = await fetch(base + '/api/table', { method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('Access-Control-Allow-Credentials'), null);
  await call(a, 'view', {}, 403, { Cookie: 'ypplayer=bogus' });
  await call(a, 'view', {}, 403, { Authorization: 'Bearer ' + a });
  await call(a, 'profile', {}, 400);
  assert.deepEqual((await call(a, 'view')).choices, [1, 3, 5]);
  await call(a, 'pick', { seq: 0, value: 2 }, 400);
  const first = await call(a, 'pick', { seq: 0, value: 5 });
  assert.equal(first.phase, 'waiting');
  const { invite } = first;
  assert.deepEqual(first, await call(a, 'pick', { seq: 0, value: 5 }));
  await call(a, 'pick', { seq: 0, value: 1 }, 409);
  const preview = await call(b, 'view', { invite });
  assert.deepEqual(Object.keys(preview).sort(), [
    'choices',
    'peer',
    'phase',
    'ref',
    'rule',
    'seq',
  ]);
  assert.equal(preview.phase, 'join');
  const action = { invite, seq: preview.seq, ref: preview.ref, value: 5 };
  await call(b, 'pick', { ...action, seq: 0 }, 409);
  await call(b, 'pick', { ...action, ref: 'elsewhere' }, 409);
  await call(b, 'pick', { ...action, value: 4 }, 400);
  assert.equal((await call(a, 'view')).count, 1);
  const tie = await call(b, 'pick', action);
  assert.equal(tie.phase, 'result');
  assert.equal(tie.host, false);
  assert.deepEqual(
    tie.scores.map((p) => p.score),
    ['0 分', '0 分'],
  );
  assert.deepEqual(tie, await call(b, 'pick', action));
  await call(c, 'pick', action, 409);
  await call(b, 'next', { invite, seq: 1 }, 403);
  await call(b, 'accept', { invite, seq: 1, opponent: tie.opponent }, 409);
  await call(b, 'request', { invite, seq: 1, opponent: 'forged' }, 409);
  assert.equal(
    (await call(b, 'request', { invite, seq: 1, opponent: tie.opponent }))
      .friend,
    'sent',
  );
  const { opponent, friend } = await call(a, 'view');
  assert.equal(friend, 'pending');
  await call(a, 'request', { seq: 1, opponent }, 409);
  assert.equal((await call(a, 'decline', { seq: 1, opponent })).friend, 'none');
  await call(a, 'request', { seq: 1, opponent });
  assert.equal(
    (await call(b, 'accept', { invite, seq: 1, opponent: tie.opponent }))
      .friend,
    'friend',
  );
  await call(a, 'cancel', { seq: 1, opponent }, 409);
  await app.close();
  app = start();
  await app.start();
  assert.equal((await call(a, 'view')).friend, 'friend');
  const again = await call(a, 'next', { seq: 1 });
  assert.equal(again.seq, 2);
  await call(a, 'next', { seq: 1 }, 409);
  await call(b, 'pick', action, 409);
  await call(a, 'pick', { seq: 0, value: 5 }, 409);
  await call(a, 'pick', { seq: 2, value: 3 });
  const blind = await call(b, 'view', { invite });
  assert.equal(blind.phase, 'pick');
  assert(!blind.scores);
  const win = await call(b, 'pick', { invite, seq: 2, value: 5 });
  assert.equal(win.difference, '你领先 2 分');
  const loss = await call(a, 'view');
  assert.equal(loss.difference, '你落后 2 分');
  assert.equal(loss.scores[0].mine, true);
  assert.equal(win.scores[0].mine, true);
  await call(a, 'leave');
  await call(a, 'view', {}, 410);
  await call(b, 'view', { invite }, 404);
});
test('remote MCP exposes read-only discovery and preview and the sandboxed app with no account operations', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-mcp-'));
  const app = platform({ port: 54964, localOnly: true, dir });
  const base = await app.start();
  const client = new Client({ name: 'test', version: '1' });
  t.after(async () => {
    await client.close();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(base + '/api/mcp')),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name),
    ['yipai_table', 'yipai_discover'],
  );
  assert.equal(tools[0].annotations.readOnlyHint, true);
  const uri = tools[0]._meta.ui.resourceUri;
  const doc = await client.readResource({ uri });
  assert.equal(doc.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(doc.contents[0]._meta.ui.csp.connectDomains, [base]);
  const res = await client.callTool({ name: 'yipai_table', arguments: {} });
  assert.equal(res.structuredContent.phase, 'start');
  assert.deepEqual(res.structuredContent.choices, [1, 3, 5]);
  assert.equal(
    (
      await client.callTool({
        name: 'yipai_table',
        arguments: { invite: 'bad' },
      })
    ).isError,
    true,
  );
  assert.equal(
    (
      await fetch(base + '/api/mcp', {
        method: 'POST',
        headers: { Origin: 'https://invalid.example' },
      })
    ).status,
    403,
  );
});
test('dedicated MCP clients use separate seats with explicit picks, social consent, refresh and rematch', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-reply-'));
  const app = platform({ port: 54963, localOnly: true, dir });
  const base = await app.start();
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map((c) => c.close()));
    app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  async function player() {
    const c = new Client({ name: 'reply', version: '1' });
    await c.connect(
      new StreamableHTTPClientTransport(new URL(base + '/api/mcp'), {
        requestInit: {
          headers: {
            Authorization: 'Table ' + randomBytes(32).toString('hex'),
          },
        },
      }),
    );
    clients.push(c);
    const tools = (await c.listTools()).tools;
    assert.equal(tools.length, 7);
    assert.deepEqual(
      tools.filter((x) => x.annotations.readOnlyHint).map((x) => x.name),
      ['yipai_table', 'yipai_discover', 'yipai_turn'],
    );
    return async (action, args = {}, err = false) => {
      const r = await c.callTool({ name: 'yipai_' + action, arguments: args });
      assert.equal(Boolean(r.isError), err);
      return r.structuredContent;
    };
  }
  const a = await player(),
    b = await player();
  assert.equal((await a('turn')).phase, 'start');
  const { invite } = await a('pick', { seq: 0, value: 5 });
  const { seq, ref } = await b('turn', { invite });
  assert.equal(seq, 1);
  assert.equal((await a('turn')).count, 1);
  const end = await b('pick', { invite, seq, ref, value: 5 });
  assert.equal(end.phase, 'result');
  assert.equal(
    (
      await b('friend_reply', {
        invite,
        seq,
        opponent: end.opponent,
        op: 'request',
      })
    ).friend,
    'sent',
  );
  const pending = await a('turn');
  assert.equal(pending.friend, 'pending');
  assert.equal(
    (await a('friend_reply', { seq, opponent: pending.opponent, op: 'accept' }))
      .friend,
    'friend',
  );
  await b('rematch', { invite, seq }, true);
  assert.equal((await a('rematch', { seq })).seq, 2);
  await a('pick', { seq: 2, value: 3 });
  await b('pick', { invite, seq: 1, value: 5 }, true);
  assert.equal(
    (await b('pick', { invite, seq: 2, value: 5 })).difference,
    '你领先 2 分',
  );
  await a('exit_table');
  await b('turn', { invite }, true);
});
