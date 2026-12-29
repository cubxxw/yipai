// Synthetic sessions only. Exercise the HTTP boundary on each request, including
// after changes of identity, without logging a cookie, pairing code or token.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';

test('MCP keeps anonymous, browser, table and personal permissions separate after unpairing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-auth-'));
  const app = platform({ dir, port: 54986, localOnly: true });
  t.after(() => {
    app.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const origin = await app.start();
  async function post(path, data, headers = {}, expected = 200) {
    const r = await fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(data),
    });
    assert.equal(r.status, expected, path);
    return r.json();
  }
  const first = await fetch(origin + '/api/hall');
  const cookie = first.headers.get('set-cookie').split(';')[0];
  await first.json();
  const hall = (data) => post('hall', data, { origin, cookie });
  const { code, token } = await post('agent/v1/connect', {});
  const personal = { authorization: 'Bearer ' + token };
  const table = { authorization: 'Table ' + randomBytes(32).toString('hex') };
  const list = { jsonrpc: '2.0', method: 'tools/list', id: 1 };
  async function tools(headers) {
    const reply = await post('mcp', list, headers);
    assert(!JSON.stringify(reply).includes(token));
    return reply.result.tools.map((t) => t.name);
  }
  await post('mcp', list, personal, 403);
  await post('pa/arena', {}, personal, 403);
  const paired = await hall({ op: 'confirm-device', code });
  assert(paired.agent && !JSON.stringify(paired).includes(token));
  assert.equal((await post('pa/discover', {}, personal)).mode, 'paired');
  await hall({ op: 'social', on: true });
  const names = await tools(personal);
  assert(names.includes('yipai_invite') && names.includes('yipai_solve'));
  assert(names.includes('yipai_sync') && !names.includes('yipai_connect'));
  assert.equal((await post('pa/discover', {}, personal)).mode, 'social');
  await post(
    'pa/arena',
    {},
    { ...personal, 'content-type': 'text/plain' },
    415,
  );
  assert(!names.includes('yipai_pick'));
  await post('mcp', list, { ...personal, origin }, 403);
  for (const headers of [{}, { cookie }, table]) {
    const available = await tools(headers);
    assert(available.includes('yipai_discover'));
    assert.equal(available.includes('yipai_pick'), headers === table);
    for (const name of [
      'yipai_invite',
      'yipai_desk',
      'yipai_solve',
      'yipai_arena',
      'yipai_sync',
      'yipai_log',
      'yipai_ack',
    ]) {
      assert(!available.includes(name));
    }
    await post('pa/sync', {}, headers, headers.cookie ? 403 : 401);
    const reply = await post(
      'mcp',
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'yipai_discover', arguments: {} },
      },
      headers,
    );
    const data = reply.result.structuredContent;
    assert.equal(data.mode, 'public');
    for (const field of ['friends', 'inbox', 'plans']) assert(!(field in data));
    assert(!JSON.stringify(reply).includes(token));
  }
  await hall({ op: 'unpair' });
  await post('mcp', list, personal, 403);
  await post('pa/sync', {}, personal, 403);
  await post('agent/v1/desk', {}, personal, 403);
  assert((await tools(table)).includes('yipai_pick'));
});

test('malformed PA requests do not echo or log private request fragments', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-json-'));
  const app = platform({ dir, port: 54990, localOnly: true });
  t.after(() => {
    app.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const origin = await app.start();
  const log = t.mock.method(console, 'error', () => {});
  const marker = 'private_test_payload';
  const r = await fetch(origin + '/api/pa/sync', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + randomBytes(32).toString('hex'),
      'content-type': 'application/json',
    },
    body: '{"ids":[' + marker + ']}',
  });
  assert.equal(r.status, 400);
  assert(!(await r.text()).includes(marker));
  assert.equal(log.mock.callCount(), 0);
});
