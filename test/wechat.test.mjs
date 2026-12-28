import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, createCipheriv } from 'node:crypto';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { platform } from '../server.mjs';
import { wechatLogin } from '../lib/wechat.mjs';
import week from '../wechat/miniprogram/utils/week.js';
import demo from '../wechat/miniprogram/utils/demo.js';
import view from '../wechat/miniprogram/utils/presentation.js';
const DAY = 86400000;
const epoch = Date.parse('2026-12-21T00:00:00+08:00');
const alice = [7123, 4551, 9125, 3214, 8265, 8530, 7012];
const bob = [6125, 9000, 8870, 10000, 6400, 8507, 7330];
const asRows = (values) =>
  values.flatMap((step, i) =>
    step === null ? [] : [{ timestamp: (epoch + i * DAY) / 1000, step }],
  );
let port = 54869;
async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'yipai-wx-'));
  const records = new Map([
    ['a', asRows([...alice, 120, 60, 260])],
    ['b', asRows([...bob, 100, 60, 210])],
  ]);
  let today = 9;
  const server = platform({
    dir,
    port: port++,
    localOnly: true,
    now: () => epoch + today * DAY,
    miniLogin: async ({ code }, read) => ({
      openid: 'identity:' + code,
      records: read ? records.get(code) || asRows(bob) : undefined,
    }),
  });
  const url = await server.start();
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (code, action = 'home', other = {}, status = 200) => {
    const agent = ['claim', 'report'].includes(action);
    const r = await fetch(
      url + '/api/wechat/' + (agent ? 'agent/' + action : 'week'),
      {
        method: 'POST',
        headers: agent
          ? { authorization: 'Bearer ' + code }
          : { 'content-type': 'application/json' },
        body: agent ? null : JSON.stringify({ code, action, ...other }),
      },
    );
    const v = await r.json();
    assert.equal(r.status, status, action + ' ' + JSON.stringify(v));
    assert.equal(r.headers.get('set-cookie'), null);
    assert.ok(!JSON.stringify(v).includes('identity:'));
    return v;
  };
  return { records, call, set: (n) => (today = n) };
}
test('Shanghai Monday boundary, no counting future or missing days, ties and true zero', () => {
  assert.equal(week.monday(week.day(epoch - 1)), week.day(epoch) - 7);
  const v = week.compare(
    0,
    5,
    [null, 100, 0, 1000, 0, 10],
    [99, null, 0, 0, 2, 20],
  );
  assert.deepEqual([v.a, v.b, v.valid], [1, 1, 3]);
  assert.deepEqual(
    v.line.map((d) => d.who),
    ['meMissing', 'peerMissing', 'tie', 'me', 'peer', 'today', 'later'],
  );
  const pair = view.pageView(demo.demo(), 'pair', 'sample').pair;
  assert.deepEqual(
    [pair.a, pair.b, pair.title],
    [4, 3, '少走 8,412 步，你却赢了'],
  );
  assert.equal(pair.cells[5].tip, '23');
  assert.equal(week.personal(alice).average, '6,831');
});
test('WeRun: exchange one-use code, enforce app identity and recency using synthetic payload', async () => {
  const key = randomBytes(16),
    iv = randomBytes(16);
  const login = wechatLogin({
    appid: 'yptest',
    secret: 'local-test',
    now: () => epoch,
    request: async (url) => {
      assert.equal(new URL(url).searchParams.get('js_code'), 'one-time');
      return {
        ok: true,
        json: async () => ({
          session_key: key.toString('base64'),
          openid: 'test',
        }),
      };
    },
  });
  const data = (appid, timestamp) => {
    const cipher = createCipheriv('aes-128-cbc', key, iv);
    const encryptedData = Buffer.concat([
      cipher.update(
        JSON.stringify({
          stepInfoList: asRows(alice),
          watermark: { appid, timestamp },
        }),
      ),
      cipher.final(),
    ]).toString('base64');
    return { code: 'one-time', iv: iv.toString('base64'), encryptedData };
  };
  const result = await login(data('yptest', epoch / 1000), true);
  assert.deepEqual(result.records, asRows(alice));
  await assert.rejects(login(data('other', epoch / 1000), true), /失效/);
  await assert.rejects(login(data('yptest', epoch / 1000 - 800), true), /失效/);
  await assert.rejects(login({ code: 'one-time', steps: alice }, true), /失效/);
  await assert.rejects(wechatLogin({})({}, true), /未连接/);
});
test('two phones, join is idempotent, no leakage to invitees, mutual replay and late sync', async (t) => {
  const { call, set } = await fixture(t);
  const a = await call('a', 'sync');
  assert.deepEqual(a.values, alice);
  const token = a.token;
  const peek = await call('b', 'peek', { token });
  assert.equal(peek.peer, a.alias);
  assert.equal(peek.values, undefined);
  await call('a', 'join', { token }, 400);
  const b = await call('b', 'join', { token });
  const p = b.pairs[0];
  assert.deepEqual([p.a, p.b, p.diff, p.line[5].margin], [3, 4, 8412, 23]);
  assert.equal(p.line.filter((x) => x.margin).length, 1);
  assert.notEqual(b.token, token);
  assert.deepEqual((await call('b', 'join', { token })).pairs, b.pairs);
  const id = p.id;
  assert.equal((await call('a')).pairs[0].a, 4);
  assert.equal((await call('c')).pairs.length, 0);
  await call('c', 'vote', { id }, 409);
  await call('a', 'vote', { id });
  assert.equal((await call('b')).pairs.length, 1);
  assert.equal((await call('b')).pairs[0].asked, true);
  await call('a', 'cancel', { id });
  assert.equal((await call('b')).pairs[0].asked, false);
  await call('a', 'vote', { id });
  const replay = await call('b', 'vote', { id });
  assert.equal(replay.pairs.length, 2);
  assert.equal(replay.pairs[0].valid, 0);
  assert.match(
    view.pageView(replay, 'pair', replay.focus).pair.hint,
    /2 天待同步/,
  );
  const next = (await call('a', 'sync')).pairs[0];
  assert.deepEqual([next.a, next.b, next.valid], [1, 0, 2]);
  assert.equal(next.line[2].who, 'today');
  assert.equal(next.diff, null);
  assert.match(
    view.pageView(await call('a'), 'pair', next.id).pair.hint,
    /双方记录已齐，计至昨天/,
  );
  assert.equal(
    next.line.some((d) => d.margin),
    false,
  );
  set(10);
  assert.equal((await call('b', 'sync')).pairs[0].valid, 2);
  assert.equal((await call('a', 'sync')).pairs[0].valid, 3);
  await call('a', 'cancel', { id }, 409);
  set(14);
  assert.equal((await call('d', 'peek', { token })).start, a.week);
  assert.equal((await call('d', 'join', { token })).pairs[0].start, a.week);
  set(21);
  await call('c', 'join', { token }, 410);
  set(35);
  assert.deepEqual((await call('a')).pairs, []);
});
test('four guests per card, failures roll back, revocation, rotate invite and erase', async (t) => {
  const { call, records } = await fixture(t);
  const { token } = await call('a', 'sync');
  records.set('z', []);
  await call('z', 'join', { token }, 422);
  assert.equal((await call('z')).pairs.length, 0);
  await Promise.all(
    ['b', 'c', 'd', 'e'].map((x) => call(x, 'join', { token })),
  );
  await call('f', 'join', { token }, 409);
  assert.equal((await call('a')).pairs.length, 4);
  assert.equal((await call('a')).slots, 0);
  assert.equal(view.pageView(await call('a'), 'mine').canShare, false);
  assert.equal((await call('a', 'revoke')).token, '');
  await call('f', 'peek', { token }, 410);
  assert.equal((await call('a', 'sync')).token, '');
  assert.notEqual((await call('a', 'enable')).token, token);
  await call('a', 'erase');
  assert.equal((await call('b')).pairs.length, 0);
  assert.equal((await call('a')).values, null);
});
test('Agent code claimed once, reports only outcomes, revocable and expiring', async (t) => {
  const { call, set } = await fixture(t);
  const { token } = await call('a', 'sync');
  await call('b', 'join', { token });
  const { grant } = await call('a', 'issue');
  await call(grant, 'report', {}, 401);
  const { token: access } = await call(grant, 'claim');
  await call(grant, 'claim', {}, 401);
  const view = await call(access, 'report');
  assert.equal(view.matches[0].me, 4);
  assert.doesNotMatch(
    JSON.stringify(view),
    /token|diff|value|margin|7123|8123|8412/,
  );
  await call('a', 'disconnect');
  await call(access, 'report', {}, 401);
  const pending = await call('a', 'issue');
  set(10);
  await call(pending.grant, 'claim', {}, 401);
  const c = await call((await call('a', 'issue')).grant, 'claim');
  set(15);
  await call(c.token, 'report', {}, 401);
});
test('Page calls privacy, login, WeRun only after opt-in, shared card excludes private results', async () => {
  let definition;
  const events = [];
  const wx = {
    getMenuButtonBoundingClientRect: () => ({ top: 42, height: 32 }),
    getWindowInfo: () => ({ statusBarHeight: 36 }),
    getAccountInfoSync: () => ({ miniProgram: { appId: 'test' } }),
    hideShareMenu() {},
    showShareMenu() {},
    getStorageSync: () => false,
    setStorageSync() {},
    requirePrivacyAuthorize: ({ success }) => {
      events.push('privacy');
      success();
    },
    login: ({ success }) => {
      events.push('login');
      success({ code: 'x' });
    },
    getWeRunData: ({ success }) => {
      events.push('read');
      success({ iv: 'iv', encryptedData: 'opaque' });
    },
    request: ({ data, success }) => {
      events.push(data.action);
      success({ statusCode: 200, data: { ...demo.demo(), token: 'own' } });
    },
  };
  const src = (p) =>
    readFileSync(
      new URL('../wechat/miniprogram/' + p + '.js', import.meta.url),
      'utf8',
    );
  const transport = { exports: {} };
  runInNewContext(src('utils/transport'), {
    module: transport,
    wx,
    require: () => ({ liveAppId: 'test', endpoint: 'https://example.org' }),
  });
  const req = createRequire(
    new URL('../wechat/miniprogram/pages/week/index.js', import.meta.url),
  );
  runInNewContext(src('pages/week/index'), {
    Page: (p) => (definition = p),
    wx,
    require: (x) => (x.endsWith('transport') ? transport.exports : req(x)),
  });
  const p = definition;
  p.setData = (patch) => Object.assign(p.data, patch);
  await p.onLoad({});
  await p.onShow();
  assert.deepEqual(events, []);
  await p.primary();
  assert.deepEqual(events, ['privacy', 'login', 'read', 'sync']);
  assert.equal(p.data.mode, 'mine');
  assert.equal(p.onShareAppMessage().path, '/pages/week/index?invite=own');
  p.paint('pair', 'sample');
  assert.doesNotMatch(
    JSON.stringify(p.onShareAppMessage()),
    /阿夏|8412|sample/,
  );
  p.showSample();
  assert.doesNotMatch(p.onShareAppMessage().path, /invite=/);
  p.exitSample();
  wx.getWeRunData = ({ fail }) => fail();
  await p.refresh(false);
  assert.equal(p.data.settings, true);
});
