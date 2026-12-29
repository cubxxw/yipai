import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { platform } from '../server.mjs';
import { makeDuo } from '../lib/duo.mjs';

test('the same room can host blind Agent tasks and a private film, including retries, departure and expiry', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'yp-duo-'));
  let time = Date.now();
  const p = platform({ port: 54893, dir, localOnly: true, now: () => time });
  try {
    const base = (await p.start()) + '/api/';
    async function post(path, b, headers = {}, status = 200) {
      const r = await fetch(base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(b),
      });
      const data = await r.json();
      assert.equal(r.status, status, [path, b.op, data.error].join(' '));
      return data;
    }
    async function web() {
      const r = await fetch(base + 'hall');
      await r.json();
      const headers = {
        origin: new URL(base).origin,
        cookie: r.headers.get('set-cookie').split(';')[0],
      };
      return (b, s, clip) =>
        post('hall' + (clip ? '/clip' : ''), b, headers, s);
    }
    async function pair(user) {
      const { code, token } = await post('agent/v1/connect', {});
      const { agent } = await user({ op: 'confirm-device', code });
      return {
        agent,
        call: (op, b = {}, s) =>
          post('agent/v1/' + op, b, { authorization: 'Bearer ' + token }, s),
      };
    }
    const a = await web(),
      b = await web(),
      outsider = await web();
    const A = await pair(a),
      B = await pair(b);
    const start = {
      op: 'create',
      game: 'twist',
      stamp: randomUUID(),
      question: '可以把原片发到群里吗？',
      a: '可以',
      b: '只发给本人',
      correct: 1,
      why: '只有本人同意了私发。',
    };
    const {
      room: { id, code },
    } = await a(start);
    const read = { op: 'room', id };
    assert.equal((await a(start)).room.id, id);
    assert(
      !JSON.stringify(await b({ op: 'preview', code })).includes(
        start.question,
      ),
    );
    const { room: guest } = await b({ op: 'enter', code });
    assert.deepEqual(guest.rows, []);
    assert.equal(guest.g.answer, undefined);
    assert(!JSON.stringify(guest).includes(start.why));
    await outsider({ op: 'enter', code }, 409);
    const grant = { op: 'delegate', id, seq: 1, agent: B.agent.id, on: true };
    const solve = { room: id, seq: 1, pick: 1, reason: '按授权范围分享' };
    await B.call('solve', solve, 403);
    await b(grant);
    assert.deepEqual((await A.call('desk')).duels, []);
    const [task] = (await B.call('desk')).duels;
    assert.deepEqual(task, {
      room: id,
      seq: 1,
      title: '加一关',
      question: start.question,
      labels: [start.a, start.b],
    });
    await b({ ...grant, on: false });
    await B.call('solve', solve, 403);
    await b(grant);
    await b({ op: 'play', id, seq: 1, value: 0, source: 'manual' }, 409);
    await B.call('solve', solve);
    await B.call('solve', solve);
    await B.call('solve', { ...solve, pick: 0 }, 409);
    const done = (await a(read)).room;
    assert.equal(done.result, '挑战成功');
    assert.equal(done.rows[1].reason, solve.reason);
    assert.equal(done.g.why, start.why);
    const next = (seq, game) => ({
      op: 'next',
      id,
      seq,
      game,
      stamp: randomUUID(),
    });
    const exam = next(1, 'exam');
    const e = (await a(exam)).room;
    assert.deepEqual(e.g, (await b(read)).room.g);
    assert(!e.g.answer && !e.g.why);
    await B.call('solve', solve, 409);
    await a({ ...grant, agent: A.agent.id, seq: 2 });
    await b({ ...grant, seq: 2 });
    assert.deepEqual(
      (await A.call('desk')).duels,
      (await B.call('desk')).duels,
    );
    await A.call('solve', { room: id, seq: 2, pick: 0, reason: '盲答甲' });
    assert(!JSON.stringify((await b(read)).room).includes('盲答甲'));
    await B.call('solve', { room: id, seq: 2, pick: 0 });
    const tie = (await a(read)).room;
    assert.match(tie.result, /平局/);
    assert(tie.g.answer);
    assert.equal(tie.past.length, 1);
    assert.deepEqual((await A.call('desk')).duels, []);
    const again = (await a(next(2, 'exam'))).room;
    assert.notEqual(again.g.prompt, e.g.prompt);
    await B.call('solve', { ...solve, seq: 3 }, 403);
    await b({ ...grant, seq: 3 });
    await b({ op: 'unpair' });
    await B.call('solve', { ...solve, seq: 3 }, 403);
    const manual = { op: 'play', id, seq: 3, value: 0, source: 'manual' };
    await b(manual);
    assert.equal((await a(manual)).room.rows[1].source, '手动录入');
    const { ticket } = await post('mini/guest', {});
    const mini = (b, s, clip) =>
      post(
        'mini/hall' + (clip ? '/clip' : ''),
        b,
        { authorization: 'Bearer ' + ticket },
        s,
      );
    await a(next(3, 'reel'));
    await b({ op: 'leave', id });
    const peer = (await mini({ op: 'enter', code })).me.id;
    const bytes = Buffer.alloc(48);
    bytes.writeUInt32BE(12);
    bytes.write('ftypisom', 4);
    bytes.writeUInt32BE(36, 12);
    bytes.write('moov', 16);
    bytes.writeUInt32BE(28, 20);
    bytes.write('mvhd', 24);
    bytes.writeUInt32BE(1000, 40);
    bytes.writeUInt32BE(5300, 44);
    const up = {
      op: 'upload',
      stamp: randomUUID(),
      id,
      seq: 4,
      peer,
      data: bytes.toString('base64'),
    };
    await mini(up, 403, true);
    await a({ ...up, peer: 'other' }, 409, true);
    await a({ ...up, data: 'x' }, 400, true);
    const { clip } = await a(up, 200, true);
    assert.equal((await a(up, 200, true)).clip, clip);
    const get = { op: 'download', id, seq: 4, clip };
    await b(get, 403, true);
    assert.equal((await mini(get, 200, true)).data, up.data);
    assert(!JSON.stringify(await mini(read)).includes(up.data));
    await a({ ...grant, agent: A.agent.id, seq: 4 }, 409);
    const pick = { op: 'play', id, seq: 4, clip, value: 2 };
    await mini({ ...pick, value: 6 }, 400);
    await a(pick);
    assert.deepEqual((await mini(read)).room.rows, []);
    const result = (await mini({ ...pick, value: 5 })).room;
    assert.equal(result.result, '你们相差 3 秒');
    assert.equal(result.rows[0].detail, '00:05');
    await a(next(4, 'reel'));
    await mini(get, 409, true);
    const repeat = { ...up, seq: 5, stamp: randomUUID() };
    const second = await a(repeat, 200, true);
    await a({ ...pick, seq: 5, clip: second.clip });
    await mini({ op: 'leave', id });
    await b({ op: 'enter', code });
    assert.equal((await b(read)).room.g.clip, undefined);
    assert.deepEqual((await b(read)).room.past, []);
    await b({ ...get, seq: 5, clip: second.clip }, 410, true);
    const third = await a(
      { ...repeat, peer: (await b(read)).me.id },
      200,
      true,
    );
    assert(!(await a(read)).room.done);
    time += 1800001;
    await b({ ...get, seq: 5, clip: third.clip }, 410, true);
    assert.equal((await a(read)).room.g.clip, undefined);
    const fourth = await a(
      { ...repeat, stamp: randomUUID(), peer: (await b(read)).me.id },
      200,
      true,
    );
    const same = { ...pick, seq: 5, clip: fourth.clip, value: 0 };
    await a(same);
    await a(same);
    assert.equal((await b(same)).room.result, '你们选中了同一秒');
    await a({ op: 'invite', id, friends: ['not-a-friend'] }, 409);
    await a(next(5, 'clock'));
    await mini({ op: 'enter', code });
    await a(next(6, 'exam'), 409);
    assert.equal((await b(read)).room.g.kind, 'clock');
  } finally {
    p.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('exam variants keep the answer unique and rotate the situation', () => {
  let last;
  for (let i = 0; i < 300; i++) {
    const g = makeDuo({ game: 'exam' }, last);
    assert.equal(new Set(g.labels).size, 4);
    assert(g.labels[g.correct]);
    assert.notEqual(g.scenario, last?.scenario);
    last = g;
  }
});
