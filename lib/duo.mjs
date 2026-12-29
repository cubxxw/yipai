// Only the current question, never the answer key, crosses the Agent boundary.
import { randomInt } from 'node:crypto';
import { line, requireOK as ok } from '../public/shared/rules.mjs';

import { duoCards } from './duo-cards.mjs';
export { duoCards };

const card = (id) => duoCards.find((x) => x.id === id);
const letters = ['A', 'B', 'C', 'D'];
const clock = (n) =>
  [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0')).join(':');
function exam(prev) {
  // Fresh inputs, one verifiable answer, no speed advantage from submitting first.
  const n = randomInt(11, 38),
    slack = randomInt(4, 16);
  const scenarios = [
    () => {
      const end = 18 * 60 + randomInt(5, 55),
        last = end - n - slack;
      return [
        `电影 ${clock(end)} 开场，要提前 ${slack} 分钟进场。从家到座位要 ${n} 分钟。最晚几点出门？`,
        [last, last + slack, last - slack, last + 1].map(clock),
        `从开场时间倒推 ${slack + n} 分钟。`,
      ];
    },
    () => {
      const total = n * 3 + slack;
      return [
        `买三张票，每张 ${n} 元。三个人合用一个 ${slack} 元的储物柜，整单再减 ${slack - 2} 元。一共付多少？`,
        [total - slack + 2, total, total + slack + 2, total - slack].map(
          (v) => v + ' 元',
        ),
        `柜费和优惠相抵后，三张票加 2 元。`,
      ];
    },
    () => {
      const start = 12 * 60 + randomInt(0, 40),
        k = randomInt(2, 6),
        first = start + k * slack;
      return [
        `从 ${clock(start)} 起每 ${slack} 分钟一班车。你在 ${clock(first - randomInt(1, slack))} 到站，坐上下一班，车程 ${n} 分钟。几点下车？`,
        [first + n, first + n + slack, first + n - slack, first + n - 1].map(
          clock,
        ),
        `下一班 ${clock(first)} 发车，再坐 ${n} 分钟。`,
      ];
    },
    () => {
      const start = 14 * 60 + randomInt(0, 4) * 5;
      const busy = start + 30;
      const duration = randomInt(4, 7) * 5;
      const open = busy + duration + 5;
      return [
        `约 30 分钟电话，两人都只在 ${clock(start)}–${clock(open + 45)} 有空。甲在 ${clock(busy)}–${clock(busy + duration)} 有会，两场之间至少留 5 分钟。乙在 ${clock(start)}–${clock(start + 10)} 有会。最早几点能打？`,
        [open, busy + duration, start + 15, open + 5].map(clock),
        `甲开会前的空档不够，散会后留出 5 分钟，最早 ${clock(open)}。`,
      ];
    },
    () => {
      const [a, b, c] = [
        ['阿梨', '小舟', '阿夏'],
        ['小雨', '阿辰', '小满'],
        ['阿澄', '小野', '阿晨'],
      ][randomInt(3)];
      const change = randomInt(2);
      return [
        `一张三人合照，收件人须得到所有出镜人同意（默认同意发给自己）。${a} 只同意发给${b}，${b} 同意三人互发，${c} 只同意发给${change ? b : a}。最多能私发给谁？`,
        change ? [b, a, c, '谁都不能'] : [a, b, c, '谁都不能'],
        `${a} 允许的范围与${c} 允许的范围，交集只有${change ? b : a}。`,
      ];
    },
  ];
  const pool = scenarios.filter((_, i) => i !== prev?.scenario);
  const chosen = pool[randomInt(pool.length)];
  const [prompt, labels, why] = chosen();
  const correct = randomInt(labels.length);
  [labels[0], labels[correct]] = [labels[correct], labels[0]];
  return { prompt, labels, correct, why, scenario: scenarios.indexOf(chosen) };
}
export function makeDuo(b, prev) {
  const g = card(b.game);
  if (!g) return;
  if (g.id === 'exam') return { ...g, ...exam(prev) };
  if (g.id === 'reel') return { ...g };
  const labels = [line(b.a, 40), line(b.b, 40)];
  ok(
    labels[0] !== labels[1] && [0, 1].includes(b.correct),
    '写两个不同的选项，再选定答案',
  );
  return {
    ...g,
    prompt: line(b.question, 150),
    labels,
    correct: b.correct,
    why: line(b.why || '', 100, 0),
  };
}

export function duoService({
  db,
  all,
  get,
  run,
  agents,
  round,
  access,
  members,
  now,
  key,
  seal,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS duo_turns(
    party TEXT, seq INTEGER, uid TEXT, agent TEXT, label TEXT, reason TEXT,
    PRIMARY KEY(party,seq,uid));
    CREATE INDEX IF NOT EXISTS duo_agent ON duo_turns(agent);
  `);
  const turn = (p, seq, uid) =>
    get(
      'SELECT * FROM duo_turns WHERE party=? AND seq=? AND uid=?',
      p.id,
      seq,
      uid,
    );
  const move = (p, uid) =>
    get(
      'SELECT pick FROM party_moves WHERE party=? AND seq=? AND uid=?',
      p.id,
      p.seq,
      uid,
    );
  const clips = new Map();
  function clear(id) {
    clearTimeout(clips.get(id)?.timer);
    clips.delete(id);
  }
  function clipFor(p) {
    const entry = clips.get(p.id);
    if (entry && entry.expires <= Number(now())) clear(p.id);
    const c = clips.get(p.id);
    return c?.seq === p.seq ? c : null;
  }
  function open(p, g) {
    if (g.kind === 'twist')
      run(
        'INSERT INTO party_moves VALUES(?,?,?,?)',
        p.id,
        p.seq + 1,
        p.owner,
        g.correct,
      );
    clear(p.id);
  }
  function leave(p, uid) {
    clear(p.id);
    if (!p.seq || round(p.id, p.seq).sealed) return;
    run(
      'DELETE FROM duo_turns WHERE party=? AND seq=? AND uid=?',
      p.id,
      p.seq,
      uid,
    );
    if (JSON.parse(round(p.id, p.seq).spec).kind === 'reel')
      run('DELETE FROM party_moves WHERE party=? AND seq=?', p.id, p.seq);
  }
  function live(p, seq) {
    ok(seq === p.seq && seq, '这局已更换，请刷新', 409);
    const r = round(p.id, seq),
      g = JSON.parse(r.spec);
    ok(g.duo, '请打开双人玩法');
    return { r, g };
  }
  function video(uid, b) {
    const p = access(uid, b.id, b.op === 'upload'),
      { r, g } = live(p, b.seq);
    ok(g.kind === 'reel', '请先开一局返片');
    const peer = members(p.id).find((x) => x.id !== p.owner);
    ok(peer, '等朋友进房后再分享', 409);
    const c = clipFor(p);
    if (b.op === 'download') {
      ok(
        c && c.peer === peer.id && c.id === b.clip,
        '视频已过期，请重新开局',
        410,
      );
      return {
        data: c.data.toString('base64'),
        remainingMs: c.expires - Number(now()),
      };
    }
    ok(
      b.op === 'upload' && b.peer === peer.id,
      '房间成员已变，请重新确认',
      409,
    );
    const stamp = line(b.stamp, 80);
    if (c?.stamp === stamp) return { clip: c.id };
    ok(
      !r.sealed && !c && !move(p, uid) && !move(p, peer.id),
      '这局已有视频或选择，请开新局',
      409,
    );
    ok(
      typeof b.data === 'string' && b.data.length <= 11184812,
      '请选择 8 MB 以内的 MP4',
    );
    const data = Buffer.from(b.data, 'base64');
    ok(data.length <= 8388608, '请选择 8 MB 以内的 MP4');
    const duration = movieSeconds(data);
    ok(duration > 0 && duration <= 60, '请选择 60 秒以内的 MP4 视频');
    let bytes = data.length;
    for (const v of clips.values()) bytes += v.data.length;
    ok(bytes <= 128 * 1024 * 1024, '临时视频空间已满，请稍后再试', 503);
    const id = key(),
      ttl = 30 * 60 * 1000;
    clips.set(p.id, {
      id,
      seq: p.seq,
      stamp,
      peer: peer.id,
      data,
      duration,
      expires: Number(now()) + ttl,
      timer: setTimeout(() => clear(p.id), ttl).unref(),
    });
    return { clip: id };
  }
  function delegate(p, uid, b) {
    const { r, g } = live(p, b.seq);
    ok(g.labels && !r.sealed && !move(p, uid), '本局无法委托', 409);
    if (b.on === false) {
      run(
        'DELETE FROM duo_turns WHERE party=? AND seq=? AND uid=?',
        p.id,
        p.seq,
        uid,
      );
      return;
    }
    const a = agents.link(uid);
    ok(b.on === true && a && a.id === b.agent, '请先确认当前连接的 Agent', 403);
    run(
      'INSERT OR REPLACE INTO duo_turns VALUES(?,?,?,?,?,NULL)',
      p.id,
      p.seq,
      uid,
      a.id,
      a.name,
    );
  }
  function play(p, uid, b, agent) {
    const { r, g } = live(p, b.seq),
      prior = move(p, uid),
      t = turn(p, p.seq, uid);
    ok(!(g.kind === 'twist' && uid === p.owner), '出题人不能代答', 403);
    const value = b.value;
    if (g.kind === 'reel') {
      const clip = clipFor(p);
      ok(!agent && clip && clip.id === b.clip, '视频已更换或过期，请刷新', 409);
      ok(
        Number.isInteger(value) && value >= 0 && value < clip.duration,
        '请选择视频中的一秒',
      );
    } else {
      ok(
        Number.isInteger(value) && value >= 0 && value < g.labels.length,
        '请选择题目中的选项',
      );
      if (agent) ok(t?.agent === agent.id, '未获本局授权', 403);
      else
        ok(
          b.source === 'manual' &&
            (!t?.agent || t.agent !== agents.link(uid)?.id),
          '请先撤回委托，再手动录入',
          409,
        );
    }
    const reason = g.labels ? line(b.reason ?? '', 80, 0) : '';
    if (prior) {
      ok(
        value === prior.pick &&
          (t?.reason || '') === reason &&
          (t?.agent || null) === (agent?.id || null),
        '已经提交，不能修改',
        409,
      );
      return;
    }
    ok(!r.sealed, '已经揭晓', 409);
    if (g.labels)
      run(
        'INSERT OR REPLACE INTO duo_turns VALUES(?,?,?,?,?,?)',
        p.id,
        p.seq,
        uid,
        agent?.id || null,
        agent?.name || '手动录入',
        reason,
      );
    run('INSERT INTO party_moves VALUES(?,?,?,?)', p.id, p.seq, uid, value);
    seal(p);
    run('UPDATE parties SET updated=? WHERE id=?', Number(now()), p.id);
  }
  function agentAction(agent, action, b) {
    if (action === 'solve') {
      const p = access(agent.uid, b.room);
      play(
        p,
        agent.uid,
        { seq: b.seq, value: b.pick, reason: b.reason },
        agent,
      );
      return { state: 'done', room: p.id, seq: p.seq, pick: b.pick };
    }
    const tasks = all(
      `SELECT t.party,t.seq,r.spec FROM duo_turns t
      JOIN parties p ON p.id=t.party AND p.seq=t.seq AND p.closed=0
      JOIN party_members m ON m.party=t.party AND m.uid=t.uid
      JOIN party_rounds r ON r.party=t.party AND r.seq=t.seq
      WHERE t.agent=? AND t.uid=? AND t.reason IS NULL AND r.sealed=0`,
      agent.id,
      agent.uid,
    );
    return tasks.map((x) => {
      const { prompt, labels, title } = JSON.parse(x.spec);
      return { room: x.party, seq: x.seq, title, question: prompt, labels };
    });
  }
  function board(p, r, uid, g, moves) {
    const own = moves.find((x) => x.id === uid),
      show = !!(r.sealed && own);
    const reel = g.kind === 'reel',
      twist = g.kind === 'twist';
    const clip = reel && p.seq === r.seq && clipFor(p);
    const visible = { ...card(g.kind), roundNumber: g.roundNumber || r.seq };
    if (!r.sealed || show) {
      if (clip)
        visible.clip = {
          id: clip.id,
          duration: clip.duration,
          expires: clip.expires,
        };
      if (!reel) {
        visible.prompt = g.prompt;
        visible.choices = g.labels.map((label, value) => ({
          value,
          label,
          letter: letters[value],
        }));
        if (show || (twist && uid === p.owner)) {
          visible.answer = letters[g.correct] + ' · ' + g.labels[g.correct];
          visible.why = g.why;
        }
      }
    }
    const winner = moves.filter((x) => x.pick === g.correct);
    const rows = moves
      .filter((x) => show || x === own)
      .map((x) => {
        const t = turn(p, r.seq, x.id),
          host = twist && x.id === p.owner,
          hit = x.pick === g.correct;
        return {
          id: x.id,
          name: x.id === uid ? '你' : x.name,
          detail: reel
            ? clock(x.pick)
            : letters[x.pick] + ' · ' + g.labels[x.pick],
          note: reel
            ? '喜欢的瞬间'
            : host
              ? '房主答案'
              : show
                ? hit
                  ? '答对'
                  : '答错'
                : '已锁定',
          source: host
            ? '出题'
            : t?.agent
              ? 'Agent · ' + t.label
              : t?.label || '',
          reason: t?.reason || '',
          second: reel ? x.pick : null,
          place:
            show && !twist && !reel && winner.length === 1
              ? hit
                ? 1
                : 2
              : null,
        };
      })
      .sort((a, b) => Number(b.id === uid) - Number(a.id === uid));
    let result = '';
    if (show) {
      if (reel) {
        const gap = Math.abs(moves[0].pick - moves[1].pick);
        result = gap ? '你们相差 ' + gap + ' 秒' : '你们选中了同一秒';
      } else if (twist)
        result = winner.length === 2 ? '挑战成功' : '没猜中房主的答案';
      else
        result =
          winner.length === 1
            ? (winner[0].id === uid ? '你' : winner[0].name) + '赢了'
            : winner.length
              ? '都答对了，平局'
              : '都答错了，平局';
    }
    const t = !r.sealed && !own && !reel && turn(p, r.seq, uid);
    return {
      g: visible,
      rows,
      result,
      done: !!own,
      sealed: !!r.sealed,
      played: moves.map((x) => x.id),
      delegated: !!(t?.agent && t.agent === agents.link(uid)?.id),
    };
  }
  return {
    open,
    leave,
    delegate,
    play,
    agentAction,
    board,
    video,
    close: () => {
      for (const id of clips.keys()) clear(id);
    },
  };
}

// Read the movie header, not a client-supplied duration. Skip media payloads.
function movieSeconds(data) {
  function box(offset, end, type) {
    while (offset + 8 <= end) {
      let size = data.readUInt32BE(offset),
        header = 8;
      if (size === 1 && offset + 16 <= end) {
        size = Number(data.readBigUInt64BE(offset + 8));
        header = 16;
      }
      if (size === 0) size = end - offset;
      if (size < header || offset + size > end) return;
      if (data.toString('latin1', offset + 4, offset + 8) === type)
        return [offset + header, offset + size];
      offset += size;
    }
  }
  if (data.toString('latin1', 4, 8) !== 'ftyp') return;
  const moov = box(0, data.length, 'moov');
  const mvhd = moov && box(...moov, 'mvhd');
  if (!mvhd) return;
  const [start, end] = mvhd,
    v = data[start];
  if ((v !== 0 && v !== 1) || start + (v ? 32 : 20) > end) return;
  const scale = data.readUInt32BE(start + (v ? 20 : 12));
  const length = v
    ? Number(data.readBigUInt64BE(start + 24))
    : data.readUInt32BE(start + 16);
  return Math.ceil(length / scale);
}
