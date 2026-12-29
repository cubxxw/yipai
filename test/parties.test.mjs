import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platform } from '../server.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import presentation from '../wechat/miniprogram/utils/round.js';

test('rooms survive game changes, hold sealed choices and share the existing friend, Agent and league records', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'party-'));
  let now = Date.now();
  const launch = () =>
    platform({ port: 54866, dir, localOnly: true, now: () => now });
  let server = launch();
  try {
    const url = await server.start();
    async function call(path, payload, headers = {}, status = 200) {
      const r = await fetch(url + '/api/' + path, {
        method: payload ? 'POST' : 'GET',
        headers: {
          Connection: 'close',
          'Content-Type': 'application/json',
          ...headers,
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const d = await r.json();
      assert.equal(
        r.status,
        status,
        path + ' ' + (payload?.op || '') + ' ' + (d.error || ''),
      );
      return d;
    }
    async function web() {
      const r = await fetch(url + '/api/hall');
      await r.json();
      const h = {
        origin: url,
        cookie: r.headers.get('set-cookie').split(';')[0],
      };
      return (b, status = 200, path = 'hall') => call(path, b, h, status);
    }
    const a = await web(),
      b = await web(),
      d = await web();
    const { ticket } = await call('mini/guest', {});
    const c = (body, status = 200) =>
      call('mini/hall', body, { authorization: 'Bearer ' + ticket }, status);
    const aa = await a({ op: 'home' }),
      bb = await b({ op: 'home' });
    assert.equal(aa.guest, true);
    assert.equal(aa.rooms.length, 0);
    assert.equal(aa.edges.length, 0);
    await a({ op: 'friend', code: bb.me.code });
    assert.equal(
      (await b({ op: 'friend', id: aa.me.id })).edges[0].status,
      'friend',
    );
    const lobby = (
      await a({ op: 'create', stamp: randomUUID(), friends: [bb.me.id] })
    ).room;
    const vote = { op: 'suggest-game', id: lobby.id, game: 'clock' };
    await d(vote, 403);
    await a(vote, 409);
    await b({ op: 'enter', id: lobby.id });
    await b({ ...vote, game: 'unknown' }, 400);
    assert.equal((await b(vote)).room.vote, 'clock');
    assert.match(
      (await a({ op: 'room', id: lobby.id })).room.proposals,
      /停在/,
    );
    await b({ ...vote, game: '' });
    assert.equal((await a({ op: 'room', id: lobby.id })).room.proposals, '');
    await b(vote);
    await a({
      op: 'next',
      game: 'clock',
      id: lobby.id,
      seq: 0,
      stamp: randomUUID(),
    });
    await b(vote, 409);
    assert.equal((await b({ op: 'room', id: lobby.id })).room.vote, '');
    await a({ op: 'leave', id: lobby.id });
    assert.match(
      (await d({ op: 'preview', code: lobby.code, typed: true }, 404)).error,
      /已解散/,
    );
    const create = {
      op: 'create',
      stamp: randomUUID(),
      friends: [bb.me.id],
      game: 'clock',
    };
    const {
      room: { id, code },
    } = await a(create);
    assert.equal((await a(create)).room.id, id);
    assert.equal((await b({ op: 'home' })).invites.length, 1);
    const register = { op: 'register', player: aa.me.id, name: '小岛' };
    await a({ ...register, player: bb.me.id }, 409, 'account');
    await a({ ...register, name: ' ' }, 400, 'account');
    assert.equal((await a(register, 200, 'account')).name, register.name);
    assert.equal(
      (await a({ ...register, name: '重试' }, 200, 'account')).name,
      register.name,
    );
    const claimed = await a({ op: 'home' });
    assert(!claimed.guest);
    assert.equal(claimed.me.id, aa.me.id);
    assert.equal(claimed.rooms[0].id, id);
    assert.equal(claimed.edges[0].id, bb.me.id);
    const preview = await c({ op: 'preview', code });
    assert(!preview.room);
    assert.equal(preview.preview.count, 1);
    assert.equal(preview.preview.hand, null);
    await d({ op: 'join-number', id, code, seq: 1, value: 3 }, 409);
    await b({ op: 'enter', id });
    await c({ op: 'enter', code });
    await d({ op: 'room', id }, 403);
    const read = { op: 'room', id };
    const first = { op: 'play', id, seq: 1, value: 3017 };
    await a(first);
    const replay = {
      op: 'next',
      id,
      seq: 1,
      game: 'clock',
      replay: true,
      stamp: randomUUID(),
    };
    await a(replay, 409);
    await a(first);
    assert.equal((await c(read)).room.rows.length, 0);
    await b({ ...first, value: 2970 });
    const finish = (await c({ ...first, value: 3001 })).room;
    assert.equal(finish.rows.length, 3);
    assert.equal(finish.rows[0].note, '差 1 毫秒');
    assert(finish.sealed);
    assert.equal(
      (await a({ op: 'records' })).records.entries[0].replay,
      'clock',
    );
    assert.equal((await b({ op: 'records' })).records.entries[0].replay, '');
    assert.equal((await d({ op: 'preview', code })).preview.waitNext, false);
    await a({ ...first, value: 3002 }, 409);
    await b(
      { op: 'next', id, seq: 1, game: 'number', stamp: randomUUID() },
      403,
    );
    const ask = { op: 'suggest-again', seq: 1, id, on: true };
    await a(ask, 403);
    await d(ask, 403);
    await b(ask);
    assert((await a(read)).room.wantsMore);
    const switchGame = { op: 'suggest-game', id, seq: 1, game: 'number' };
    await b({ ...switchGame, seq: 0 }, 409);
    await b({ ...switchGame, game: 'clock' }, 400);
    assert(!(await b(switchGame)).room.requested);
    assert.equal((await a(read)).room.proposedGames[0].id, 'number');
    const no = { ...switchGame, op: 'decline-game' };
    await b(no, 403);
    await a({ ...no, seq: 0 }, 409);
    await a(no);
    assert.equal((await b(read)).room.declined, true);
    assert.equal((await a(read)).room.proposals, '');
    await b(switchGame);
    // The host taps the suggestion while another guest reopens the timer.
    const newcomer = await web();
    await newcomer({ op: 'enter', code });
    await a({ ...replay, game: 'number', stamp: randomUUID() }, 409);
    assert.equal((await a(read)).room.seq, 1);
    await newcomer({ op: 'leave', id });
    assert((await a(read)).room.sealed);
    assert.equal((await a({ op: 'records' })).records.total, 1);
    await b(ask);
    assert.equal((await a(read)).room.proposals, '');
    assert(!(await b({ ...ask, on: false })).room.requested);
    await b(ask);
    const next = {
      op: 'next',
      id,
      seq: 1,
      game: 'custom',
      question: '选哪个？',
      a: '火车',
      b: '飞机',
      stamp: randomUUID(),
    };
    await a(next);
    await a(next);
    assert.equal((await b(read)).room.requested, false);
    await b(ask, 409);
    await c(first, 409);
    await a({ ...first, seq: 2, value: 1 });
    const hidden = (await b({ ...first, seq: 2, value: 0 })).room;
    assert.equal(hidden.rows.length, 1);
    assert.equal(hidden.rows[0].note, '已选好');
    assert.equal(hidden.past.length, 1);
    const records = { op: 'records' };
    const partial = (await a(records)).records;
    assert.equal(partial.total, 1);
    assert.equal(partial.insights.recent, 1);
    assert.equal(partial.insights.together, 1);
    assert.equal(partial.entries[0].replay, '');
    assert.equal(partial.entries[0].kind, 'clock');
    assert(!JSON.stringify(partial).includes('飞机'));
    assert.equal((await d(records)).records.total, 0);
    await a({ ...records, filter: 'unknown' }, 400);
    await a({ ...records, offset: -1 }, 400);
    const end = (await c({ ...first, seq: 2, value: 1 })).room;
    assert.equal(end.sealed, true);
    assert.equal((await d({ op: 'preview', code })).preview.waitNext, true);
    assert.equal(end.rows[0].note, '猜中了');
    const revealed = (await a(records)).records.entries[0];
    assert.equal(revealed.seq, 2);
    assert.equal(revealed.finished, now);
    now += 60000;
    await d({ op: 'enter', code });
    await d({ op: 'leave', id });
    assert.deepEqual((await a(records)).records.entries[0], revealed);
    await a({ ...next, game: 'number', seq: 2, stamp: randomUUID() });
    await a({ ...first, seq: 3, value: 5 });
    const before = await d({ op: 'preview', code });
    assert.deepEqual(before.preview.hand, {
      seq: 3,
      choices: [1, 3, 5].map((value) => ({ label: String(value), value })),
    });
    const join = {
      op: 'join-number',
      id,
      code,
      seq: 3,
      name: '来客',
      value: 3,
    };
    await d({ ...join, id: randomUUID() }, 409);
    await d({ ...join, value: 4 }, 400);
    // The rejected card must not claim a seat or rename the player.
    const after = await d({ op: 'preview', code });
    assert.deepEqual(after, before);
    await b({ ...first, seq: 3, value: 5 });
    const last = (await c({ ...first, seq: 3, value: 3 })).room;
    const late = await d({ op: 'preview', code });
    assert.equal(late.preview.waitNext, true);
    assert.equal(late.preview.number, true);
    assert.equal(late.preview.hand, null);
    await d(join, 409);
    assert.equal(late.preview.rows, undefined);
    assert.equal(last.rows[0].note, '3 分');
    assert.equal(last.rows[1].note, '0 分');
    const lateGuest = await web();
    await lateGuest({ op: 'enter', code });
    await lateGuest({ ...ask, seq: 3 }, 403);
    await lateGuest({ op: 'leave', id });
    const { room: daily } = await a({
      ...next,
      game: 'daily-walk',
      seq: 3,
      stamp: randomUUID(),
    });
    assert.equal(daily.daily.board.length, 1);
    await d(join, 409);
    await d(read, 403);
    assert(!(await b(read)).room.daily.board);
    await b({ op: 'enroll', id, seq: 4 });
    await c({ op: 'enroll', id, seq: 4 });
    const { code: pair, token } = await call('agent/v1/connect', {});
    const agent = (op, body = {}) =>
      call('agent/v1/' + op, body, { authorization: 'Bearer ' + token });
    await a({ op: 'confirm-device', code: pair });
    assert.equal((await agent('arena')).parties, undefined);
    await a({ op: 'social', on: true });
    const ar = await agent('arena');
    assert.equal(ar.parties[0].count, 3);
    assert(!JSON.stringify(ar.parties).includes(code));
    assert.equal(ar.competitions.length, 0);
    await a({ op: 'track', id, seq: 4, on: true });
    const { competitions } = await agent('arena');
    const day = daily.daily.day;
    assert.equal(competitions[0].id, daily.g.contest);
    const score = { id: daily.g.contest, day, value: 32 };
    assert.equal((await agent('sync')).jobs[0].readOnly, true);
    await call(
      'agent/v1/log',
      score,
      { authorization: 'Bearer ' + token },
      403,
    );
    await a({ op: 'track', id, seq: 4, on: true, readOnly: false });
    assert.equal((await agent('sync')).jobs[0].readOnly, false);
    await agent('log', score);
    const rec = { op: 'record', id, seq: 4, day, value: 29 };
    await b(rec);
    const stats = (await c({ ...rec, value: 36 })).room.daily;
    assert.deepEqual(
      stats.board.map((x) => x.value),
      [36, 32, 29],
    );
    await a({ op: 'track', id, seq: 4, on: false });
    assert.equal((await agent('arena')).competitions.length, 0);
    await a({ op: 'rotate', id });
    assert.match((await d({ op: 'enter', code }, 404)).error, /已更新/);
    await a({ ...next, seq: 4, game: 'clock', stamp: randomUUID() });
    server.close();
    server = launch();
    await server.start();
    const revived = await c(read);
    assert.equal(revived.room.team.length, 3);
    assert.equal(revived.room.past.length, 3);
    assert.equal(revived.leagues.length, 1);
    assert.equal(revived.guest, undefined);
    const saved = (await a({ ...records, filter: 'number' })).records;
    assert.equal(saved.total, 3);
    assert.equal(saved.entries.length, 1);
    assert.equal(saved.insights.together, 3);
    assert.equal(saved.entries[0].players.length, 3);
    assert(saved.entries[0].finished > 0);
    assert.equal((await c(records)).records.total, 3);
    await c({ op: 'leave', id });
    await c(read, 403);
    assert.equal((await c({ ...read, watch: true })).room, null);
    assert.equal((await b({ ...read, watch: true })).room.id, id);
    assert.equal((await c(records)).records.total, 0);
    assert.equal((await c(records)).records.insights.companion, null);
    await a({ op: 'leave', id });
    await b(read, 404);
    assert.equal((await b({ ...read, watch: true })).room, null);
    assert.equal((await b(records)).records.total, 0);
    assert.equal((await b({ op: 'home' })).rooms.length, 0);
    await b({ op: 'friend', id: aa.me.id, remove: true });
    assert.equal((await a({ op: 'home' })).edges.length, 0);

    const { room: single } = await a({
      op: 'first-number',
      stamp: randomUUID(),
      value: 5,
    });
    const accept = { ...join, id: single.id, code: single.code, seq: 1 };
    const pairResult = await d(accept);
    assert.equal(pairResult.room.sealed, true);
    assert.equal(pairResult.room.team.length, 2);
    assert.equal(pairResult.room.difference, '你落后 2 分');
    assert.equal(pairResult.me.name, join.name);
    const total = (await a({ op: 'records' })).records;
    assert.deepEqual(total.duel, {
      wins: 1,
      losses: 0,
      draws: 0,
      played: 1,
      percent: 100,
    });
    assert.equal((await d({ op: 'records' })).records.duel.losses, 1);
    assert.equal(total.details[0].percent, 100);
    assert.equal(total.details[0].title, total.entries[0].title);
    assert.equal(total.entries[0].partner, null);
    const retry = await d(accept);
    assert.deepEqual(retry.room.rows, pairResult.room.rows);
    await d({ ...accept, value: 1 }, 409);
    await a({
      op: 'next',
      id: single.id,
      seq: 1,
      game: 'number',
      stamp: randomUUID(),
    });
    await d(accept, 409);
    assert.deepEqual((await d({ op: 'room', id: single.id })).room.played, []);
    const changed = await a({
      op: 'next',
      id: single.id,
      seq: 2,
      game: 'clock',
      stamp: randomUUID(),
    });
    assert.equal(changed.room.g.roundNumber, 2);
    assert.equal(changed.room.seq, 3);
    const move = { op: 'play', id: single.id, seq: 3 };
    await d({ ...move, seq: 2, value: 1 }, 409);
    await a({ ...move, value: 3010 });
    await d({ ...move, value: 3040 });
    const latest = (await a(records)).records.entries[0];
    assert.equal(latest.roundNumber, 2);
    assert.equal(latest.seq, 3);

    const fresh = (
      await b({ op: 'create', game: 'clock', stamp: randomUUID() })
    ).room;
    const table = (
      await b({
        op: 'next',
        id: fresh.id,
        seq: 1,
        game: 'number',
        stamp: randomUUID(),
      })
    ).room;
    const seat = { authorization: 'Table ' + randomBytes(32).toString('hex') };
    const invite = table.code;
    const tablePreview = await call('table', { op: 'view', invite }, seat);
    const hand = await call(
      'table',
      {
        op: 'pick',
        invite,
        seq: tablePreview.seq,
        ref: tablePreview.ref,
        value: 5,
      },
      seat,
    );
    assert.equal(hand.seq, 2);
    assert.equal(hand.roundNumber, 1);
    assert.equal(hand.roundNumber, table.g.roundNumber);
    await b({ op: 'play', id: table.id, seq: 2, value: 3 });
    const result = await call('table', { op: 'view', invite }, seat);
    assert.equal(result.phase, 'result');
    assert.equal(result.roundNumber, 1);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('duels keep my side stable and count only our visible head-to-head rounds', () => {
  const { roundView, opponentFor } = presentation;
  const me = { id: 'a', name: '阿夏' },
    peer = { id: 'b', name: '小北' },
    late = { id: 'c', name: '南风' };
  const a = { ...me, place: 2, detail: '选了 3', note: '3 分' },
    b = { ...peer, place: 1, detail: '选了 5', note: '5 分' };
  const tie = { game: 'number', rows: [b, { ...b, id: 'a' }] };
  const room = {
    seq: 6,
    played: ['b', 'a'],
    done: true,
    sealed: true,
    team: [me, peer],
    g: { id: 'number', kind: 'number' },
    rows: [b, a],
    difference: '你落后 2 分',
    past: [
      tie,
      { ...tie, game: 'custom' },
      { game: 'number', rows: [] },
      { game: 'number', rows: [b, a, late] },
      { game: 'number', rows: [b, { ...a, id: 'c' }] },
    ],
  };
  const view = roundView(room, me);
  assert.equal(view.scores[0].id, me.id);
  assert.equal(room.rows[0].id, peer.id);
  assert.equal(view.record, '0 胜 1 平 1 负');
  assert.equal(roundView(room, peer).record, '1 胜 1 平 0 负');
  assert.equal(opponentFor(room, me, []).id, peer.id);
  const changed = { ...room, team: [me, late] };
  assert.equal(opponentFor(changed, me, []), null);
  assert.equal(roundView(changed, me).caption, '2 人已揭晓');
  const observer = { ...changed, done: false, rows: [], difference: '' };
  assert.equal(roundView(observer, late).record, '');
  assert.equal(opponentFor(observer, late, []), null);
  const custom = {
    ...room,
    g: { kind: 'number', id: 'customSplit' },
    rows: tie.rows.map((x) => ({ ...x, note: '2.5 分' })),
    difference: '',
  };
  assert.equal(roundView(custom, me).explanation, '都选了 5，各得 2.5 分');
  assert.equal(roundView(custom, me).record, '');
});

test('same-device players get a private handoff, computed results and a new game with the same group', async () => {
  const { createRequire } = await import('node:module'),
    { runInNewContext } = await import('node:vm'),
    { readFileSync } = await import('node:fs');
  const url = new URL(
    '../wechat/miniprogram/pages/table/index.js',
    import.meta.url,
  );
  let page;
  runInNewContext(readFileSync(url, 'utf8'), {
    require: createRequire(url),
    Page(x) {
      page = x;
      x.setData = (data) => Object.assign(x.data, data);
    },
    wx: {
      getMenuButtonBoundingClientRect: () => ({ top: 32 }),
      hideShareMenu() {},
    },
  });
  const event = (dataset) => ({ currentTarget: { dataset } });
  page.onLoad({});
  page.count(event({ step: 1 }));
  assert.equal(page.data.count, 3);
  for (const [id, picks, expected] of [
    ['clock', [3080, 3004, 2992], 2],
    ['number', [2, 2, 1], 3],
    ['know', [0, 1, 0], 3],
  ]) {
    page.choose(event({ id }));
    for (const [index, pick] of picks.entries()) {
      if (index) {
        assert.equal(page.data.screen, 'pass');
        assert.equal(page.data.rows.length, 0);
        page.ready();
      }
      page.finish(pick);
    }
    assert.equal(page.data.screen, 'result');
    assert.equal(page.data.rows[0].player, expected);
    assert.equal(page.data.rows.length, 3);
    page.home();
  }
});
