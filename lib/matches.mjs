import {
  answer,
  bots,
  line,
  requireOK as ok,
} from '../public/shared/rules.mjs';
import { isGuess } from '../public/shared/registry.mjs';
import { prepare, publicParams } from '../public/shared/protocol.mjs';
const parse = JSON.parse,
  pack = JSON.stringify;
export function matchService({
  get,
  all,
  run,
  game,
  user,
  ident,
  linked,
  key,
}) {
  // Reuse an entry only for the same person, metric and calendar date. Never aggregate it into a public feed.
  function lastValue(uid, day, metric) {
    const row = get(
      `SELECT t.value FROM turns t JOIN rooms r ON r.id=t.room
 WHERE t.player=? AND r.state!='cancel' AND json_extract(r.snapshot,'$.kind')='steps'
 AND json_extract(r.params,'$.day')=? AND json_extract(r.snapshot,'$.config.metric')=?
 ORDER BY t.played DESC,t.rowid DESC LIMIT 1`,
      uid,
      day,
      metric,
    );
    return row ? parse(row.value).value : null;
  }
  const room = (id) => get('SELECT * FROM rooms WHERE id=?', id);
  const joined = (id, u) =>
    get('SELECT * FROM turns WHERE room=? AND player=?', id, u);
  function view(r, u, full = true) {
    ok(r && r.state !== 'cancel', '这局已经撤回或不存在。', 404);
    const turns = all(
      'SELECT * FROM turns WHERE room=? ORDER BY played,rowid',
      r.id,
    );
    const mine = turns.find((x) => x.player === u);
    ok(
      mine || ((!r.recip || u === r.recip) && r.state === 'open'),
      '这局已有搭档，试试自己开一局。',
      403,
    );
    const g = parse(r.snapshot),
      meta = parse(r.params);
    const result = !!mine && r.state !== 'open';
    const players = turns.map((x) => ({
      ...ident(user(x.player)),
      ...(full && (result || x.player === u) ? { answer: parse(x.value) } : {}),
    }));
    if (result && full) players.push(...(meta.cpu || []));
    return {
      id: r.id,
      owner: r.owner,
      capacity: r.capacity,
      state: r.state,
      updated: r.updated,
      played: !!mine,
      players,
      recipient: r.recip ? ident(user(r.recip)) : null,
      game: full ? g : { title: g.title, id: g.id, kind: g.kind },
      params: full ? publicParams(meta) : undefined,
      ...(full &&
      r.state === 'solo' &&
      g.id === 'know' &&
      get("SELECT 1 FROM cards WHERE room=? AND agent='local'", r.id)
        ? { canMeet: true }
        : {}),
      ...(full && result && meta.botGuess != null
        ? {
            botGuess: meta.botGuess,
            ...(r.owner === u && r.state === 'solo' ? { why: meta.why } : {}),
          }
        : {}),
      ...(full && meta.botName ? { botName: meta.botName } : {}),
      ...(full &&
      !mine &&
      get(
        'SELECT 1 FROM assignments WHERE room=? AND uid=? AND pick IS NULL',
        r.id,
        u,
      )
        ? { delegated: true }
        : {}),
      ...(full && result && meta.guestAgent
        ? { guestAgent: meta.guestAgent }
        : {}),
      ...(full && meta.botGuess != null ? { predicted: true } : {}),
      ...(full && g.kind === 'clock' && r.state === 'open'
        ? { targetMs: parse(turns[0].value).ms }
        : {}),
      ...(full && g.kind === 'steps' && !mine
        ? { previous: lastValue(u, meta.day, g.config.metric) }
        : {}),
    };
  }

  function act(action, b, uid, n, agent = null) {
    const id = typeof b.id === 'string' ? b.id : '';
    switch (action) {
      case 'play':
      case 'invite': {
        const stamp = line(b.stamp, 64);
        ok(agent || !stamp.startsWith('card-'), '请求编号不可用');
        const old = get(
          'SELECT * FROM rooms WHERE owner=? AND stamp=?',
          uid,
          stamp,
        );
        if (old) return view(old, uid);
        const solo = action === 'play';
        let g, meta, value;
        if (solo) {
          g = agent?.game ?? game(id);
          ok(b.version === g.version, '新版本已发布，请重新开局。');
          meta = prepare(g, b.params);
          value = answer(g, b.answer);
          if (agent)
            Object.assign(meta, {
              botGuess: agent.pick,
              botName: agent.name,
              why: agent.why,
            });
        } else {
          const original = room(id),
            turn = joined(id, uid);
          ok(
            turn && original && ['solo', 'done'].includes(original.state),
            '先完成自己的回合。',
          );
          g = parse(original.snapshot);
          const previous = parse(original.params);
          meta = publicParams(previous);
          if (isGuess(g)) {
            ok(original.owner === uid, '先选自己的答案，再请朋友猜。');
            if (previous.botGuess != null)
              Object.assign(meta, {
                botGuess: previous.botGuess,
                botName: previous.botName,
              });
          }
          value = parse(turn.value);
        }
        const recipient = !solo && b.to ? String(b.to) : null;
        if (recipient && !linked(uid, recipient)?.accepted) {
          // Allow a reply to a completed two-person round, without making a friend connection.
          const prior = typeof b.replyTo === 'string' && room(b.replyTo);
          ok(
            prior &&
              prior.state === 'done' &&
              prior.capacity === 2 &&
              prior.gameId === g.id &&
              recipient !== uid &&
              joined(prior.id, uid) &&
              joined(prior.id, recipient),
            '请先成为好友。',
          );
        }
        const capacity = solo
          ? 1
          : g.kind === 'number' && b.three && !recipient
            ? 3
            : 2;
        if (!solo && capacity === 2 && g.kind === 'number')
          meta.cpu = bots(g).slice(0, 1);
        const rid = key();
        run(
          'INSERT INTO rooms VALUES(?,?,?,?,?,?,?,?,?,?)',
          rid,
          uid,
          recipient,
          capacity,
          solo ? 'solo' : 'open',
          g.id,
          pack(g),
          pack(meta),
          n,
          stamp,
        );
        run('INSERT INTO turns VALUES(?,?,?,?)', rid, uid, pack(value), n);
        return view(room(rid), uid);
      }
      case 'join': {
        const r = room(id);
        ok(r && r.state !== 'cancel', '这局已被撤回。', 404);
        if (joined(id, uid)) return view(r, uid);
        view(r, uid);
        ok(r.state === 'open', '这局已经结束。');
        const g = parse(r.snapshot);
        const a = answer(g, b.answer, 'guest');
        if (isGuess(g)) {
          if (agent)
            run(
              'UPDATE rooms SET params=? WHERE id=?',
              pack({ ...parse(r.params), guestAgent: agent.name }),
              id,
            );
          run(
            'DELETE FROM assignments WHERE room=? AND pick IS NULL AND uid!=?',
            id,
            agent ? uid : '',
          );
        }
        run('INSERT INTO turns VALUES(?,?,?,?)', id, uid, pack(a), n);
        const count = get('SELECT count(*) AS n FROM turns WHERE room=?', id).n;
        run(
          'UPDATE rooms SET updated=?,state=? WHERE id=?',
          n,
          count >= r.capacity ? 'done' : 'open',
          id,
        );
        return view(room(id), uid);
      }
      case 'cancel': {
        const r = room(id);
        ok(
          r && r.owner === uid && r.state === 'open',
          '无法撤回已完成的对局。',
        );
        run("UPDATE rooms SET state='cancel' WHERE id=?", id);
        return { ok: true };
      }

      default:
        ok(false, '找不到对局操作', 404);
    }
  }
  return { room, view, act, lastValue };
}
