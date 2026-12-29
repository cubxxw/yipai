import {
  base,
  line,
  topic,
  validate,
  requireOK as ok,
} from '../public/shared/rules.mjs';
import { isGuess, topicCount } from '../public/shared/registry.mjs';

const parse = JSON.parse,
  pack = JSON.stringify;
const validPick = (pick) => ok(pick === 0 || pick === 1, '请选择 0 或 1');
export function agentCard({ theme, question, labels, pick, why }) {
  validPick(pick);
  ok(
    Array.isArray(labels) &&
      labels.length === 2 &&
      labels.every((x) => typeof x === 'string' && x.trim()),
    '需要两个选项',
  );
  const definition = validate({
    kind: 'know',
    title: '谁更懂我',
    desc: '猜猜我会选哪一个',
    config: { theme, prompt: line(question, 32), a: labels[0], b: labels[1] },
  });
  ok(definition.config.theme >= 0);
  return {
    game: {
      ...base('know'),
      ...definition,
      official: false,
      author: '我的 Agent',
    },
    q: theme,
    pick,
    why: line(why || '', 48, 0),
  };
}
// A tiny offline preference model. Repeat topics use first-party choices only.
// Across topics each picture casts a vote on quiet vs. lively and familiar vs. novel.
const features = [
  [-1, 1],
  [1, -1],
  [1, 1],
  [1, 1],
  [-1, -1],
  [-1, -1],
];
function localTurn(history, avoid) {
  const counts = Array(topicCount).fill(0),
    prefs = [0, 0];
  for (const { q, own } of history) {
    counts[q]++;
    features[q].forEach((v, i) => (prefs[i] += v * (own ? -1 : 1)));
  }
  const eligible = counts.map((count, i) => (i === avoid ? Infinity : count));
  const q = eligible.indexOf(Math.min(...eligible)),
    repeat = history.find((x) => x.q === q);
  const score = features[q].reduce((s, v, i) => s + v * prefs[i], 0);
  const pick =
    repeat?.own ?? (score === 0 ? Number(q % 2 === 1) : Number(score < 0));
  const why = repeat
    ? '你上次选了「' +
      topic(base('know'), q).labels[pick] +
      '」，这次会改主意吗？'
    : !history.length
      ? q === 0
        ? '第一次见面，赌你醒来想听见海浪。'
        : '第一次见面，我先押一个。'
      : score === 0
        ? '两边都像你，这回我碰个运气。'
        : '看过你前面的选择，我押你更喜欢' +
          (features[q][0] * (pick ? -1 : 1) > 0 ? '热闹' : '安静') +
          '的那一边。';
  return { game: base('know'), q, pick, why };
}

export function agentService({
  db,
  get,
  run,
  all,
  key,
  hash,
  matches,
  save,
  sports,
  disconnectSports,
  duoAgent,
  playAgent,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY,uid TEXT UNIQUE,name TEXT,digest TEXT UNIQUE);
 CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY,uid TEXT,agent TEXT,name TEXT,body TEXT,stamp TEXT,room TEXT, UNIQUE(agent,stamp));
 CREATE INDEX IF NOT EXISTS owner_cards ON cards(uid,room);
 CREATE TABLE IF NOT EXISTS assignments(room TEXT,uid TEXT,agent TEXT,name TEXT,pick INTEGER, PRIMARY KEY(room,uid));`);
  const link = (uid) => get('SELECT id,name FROM agents WHERE uid=?', uid);
  function disconnect(uid) {
    disconnectSports(uid);
    run('DELETE FROM agents WHERE uid=?', uid);
    run(
      "DELETE FROM cards WHERE uid=? AND room IS NULL AND agent NOT IN ('local','codex')",
      uid,
    );
    run('DELETE FROM assignments WHERE uid=? AND pick IS NULL', uid);
  }
  function register(uid, name) {
    const clean = line(name, 12);
    disconnect(uid);
    const token = key() + key();
    run('INSERT INTO agents VALUES(?,?,?,?)', key(), uid, clean, hash(token));
    return { token, name: clean };
  }
  function put(uid, agent, name, card, stamp = null) {
    const id = key();
    run(
      'INSERT INTO cards VALUES(?,?,?,?,?,?,NULL)',
      id,
      uid,
      agent,
      name,
      pack(card),
      stamp,
    );
    return id;
  }
  function current(uid) {
    let card = get(
      "SELECT * FROM cards WHERE uid=? AND room IS NULL ORDER BY agent='local',rowid LIMIT 1",
      uid,
    );
    // A guest's return challenge should not repeat the question they just saw.
    let avoid;
    if (!card || card.agent === 'local') {
      const latest = get(
        "SELECT r.owner,r.params FROM turns t JOIN rooms r ON t.room=r.id WHERE t.player=? AND r.gameId='know' AND r.state IN ('done','solo') ORDER BY t.rowid DESC LIMIT 1",
        uid,
      );
      if (latest && latest.owner !== uid) avoid = parse(latest.params).q;
      if (card && parse(card.body).q === avoid) {
        run('DELETE FROM cards WHERE id=? AND room IS NULL', card.id);
        card = null;
      }
    }
    if (!card) {
      const history = all(
        "SELECT t.value,c.body FROM cards c JOIN turns t ON t.room=c.room AND t.player=c.uid WHERE c.uid=? AND c.agent='local' ORDER BY c.rowid DESC",
        uid,
      ).map((x) => ({ own: parse(x.value).own, q: parse(x.body).q }));
      const id = put(uid, 'local', '小拍', localTurn(history, avoid));
      card = get('SELECT * FROM cards WHERE id=?', id);
    }
    const { game, q } = parse(card.body);
    return {
      id: card.id,
      game,
      q,
      name: card.name,
      local: card.agent === 'local',
    };
  }
  function play(uid, b, n) {
    const card = get('SELECT * FROM cards WHERE uid=? AND id=?', uid, b.card);
    ok(card, '这道题已失效，请刷新页面。', 409);
    if (card.room) return matches.view(matches.room(card.room), uid);
    const { game, q, pick, why } = parse(card.body);
    const out = matches.act(
      'play',
      {
        ...b,
        id: game.id,
        params: { q },
        version: game.version,
        stamp: 'card-' + card.id,
      },
      uid,
      n,
      { game, pick, why, name: card.name },
    );
    run('UPDATE cards SET room=? WHERE id=?', out.id, card.id);
    return matches.view(matches.room(out.id), uid);
  }
  function assign(uid, b) {
    const agent = link(uid),
      r = matches.view(matches.room(b.id), uid);
    ok(!r.played && isGuess(r.game) && r.state === 'open', '已无法代猜');
    if (b.cancel)
      run(
        'DELETE FROM assignments WHERE uid=? AND room=? AND pick IS NULL',
        uid,
        b.id,
      );
    else {
      ok(agent, '先连接你的 Agent');
      run(
        'INSERT OR IGNORE INTO assignments VALUES(?,?,?,?,NULL)',
        b.id,
        uid,
        agent.id,
        agent.name,
      );
    }
    return { pending: !b.cancel };
  }
  function authenticate(token) {
    const agent = get(
      'SELECT id,name,uid FROM agents WHERE digest=?',
      hash(token),
    );
    ok(agent, '连接已撤销或无效', 403);
    return agent;
  }
  function invoke(token, action, b) {
    const agent = authenticate(token);
    const { uid, id, name } = agent;
    if (action === 'discover' || action === 'invite')
      return playAgent(agent, action, b);
    if (action === 'arena') {
      const arena = sports(agent, action, b);
      const {
        mode,
        action: hint,
        suggestions,
        games,
        inbox,
      } = playAgent(agent, 'discover', {});
      return {
        ...arena,
        play: {
          mode,
          hint,
          suggestions: suggestions
            .slice(0, 3)
            .map((s) => ({
              ...s,
              title: games.find((g) => g.id === s.id).title,
            })),
          inbox,
        },
      };
    }
    // Never give a tool access to /boot, invitations by default, or the browser session.
    if (action === 'desk') {
      const tasks = all(
        "SELECT a.room,r.snapshot,r.params FROM assignments a JOIN rooms r ON r.id=a.room WHERE a.agent=? AND a.pick IS NULL AND r.state='open' AND (r.recip IS NULL OR r.recip=a.uid)",
        id,
      ).map((r) => {
        const { question, labels } = topic(
          parse(r.snapshot),
          parse(r.params).q,
        );
        return { room: r.room, question, labels };
      });
      const prepared = all(
        'SELECT id,stamp FROM cards WHERE agent=? AND room IS NULL ORDER BY rowid',
        id,
      );
      return { name, tasks, prepared, duels: duoAgent(agent, action, b) };
    }
    if (action === 'question') {
      const stamp = line(b.stamp, 64);
      const old = get(
        'SELECT id FROM cards WHERE agent=? AND stamp=?',
        id,
        stamp,
      );
      return {
        id: old?.id ?? put(uid, id, name, agentCard(b), stamp),
        state: old ? 'exists' : 'queued',
      };
    }
    if (action === 'solve') return duoAgent(agent, action, b);
    if (action === 'guess') {
      const task = get(
        'SELECT * FROM assignments WHERE room=? AND agent=?',
        b.room,
        id,
      );
      ok(task, '没有收到这局的委托', 403);
      validPick(b.pick);
      if (task.pick === null) {
        const r = matches.room(b.room);
        ok(
          r?.state === 'open' && isGuess(parse(r.snapshot)),
          '对局已关闭',
          409,
        );
        matches.act(
          'join',
          { id: b.room, answer: { guess: b.pick } },
          uid,
          Date.now(),
          { name },
        );
        run(
          'UPDATE assignments SET pick=? WHERE room=? AND uid=?',
          b.pick,
          b.room,
          uid,
        );
      }
      return { state: 'done', pick: task.pick ?? b.pick };
    }
    if (action === 'feedback') {
      const own = all(
        'SELECT c.id,c.body,t.value FROM cards c JOIN turns t ON t.room=c.room AND t.player=c.uid WHERE c.agent=? ORDER BY c.rowid',
        id,
      ).map((x) => {
        const card = parse(x.body);
        return {
          id: x.id,
          question: topic(card.game, card.q).question,
          hit: parse(x.value).own === card.pick,
        };
      });
      const guest = all(
        'SELECT a.room,a.pick,t.value FROM assignments a JOIN rooms r ON r.id=a.room JOIN turns t ON t.room=r.id AND t.player=r.owner WHERE a.agent=? AND a.pick IS NOT NULL',
        id,
      ).map((x) => ({ room: x.room, hit: x.pick === parse(x.value).own }));
      return { own, guest };
    }
    if (action === 'draft') return save(uid, b.definition);
    return sports(agent, action, b);
  }
  return {
    authenticate,
    register,
    disconnect,
    current,
    link,
    play,
    assign,
    invoke,
    put,
  };
}
