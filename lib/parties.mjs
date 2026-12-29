// One group survives many rounds. Teams, friendships and score permissions are separate.
import {
  answer,
  catalog,
  line,
  requireOK as ok,
  rules,
  score,
  topic,
  validate,
} from '../public/shared/rules.mjs';
import { duoCards, makeDuo, duoService } from './duo.mjs';
import { agentPlay } from './agent-play.mjs';
import { playRecords } from './records.mjs';
import { topics } from '../public/shared/topics.mjs';
import {
  sports,
  rank,
  reportLine,
  chase,
} from '../public/shared/competition.mjs';
import { errorMs } from '../public/shared/registry.mjs';
import { randomInt } from 'node:crypto';
const engines = {
  clock: {
    hint: (g) => '心里数 ' + g.config.seconds + ' 秒，最接近的人赢',
    setup: (g) => ({ prompt: '停在 ' + g.config.seconds + ' 秒', choices: [] }),
    read: (g, x) => answer(g, { ms: x }).ms,
    result: (g, players) =>
      players.map((p) => ({
        ...p,
        value: -errorMs(g, { ms: p.pick }),
        detail: (p.pick / 1000).toFixed(3) + ' 秒',
        note: '差 ' + errorMs(g, { ms: p.pick }) + ' 毫秒',
      })),
  },
  know: {
    hint: () => '房主先选，猜中就赢',
    setup: (g, last) => {
      const ix = g.config.theme < 0 ? randomInt(topics.length) : g.config.theme;
      const q =
        g.config.theme < 0 && ix === last ? (ix + 1) % topics.length : ix;
      const { labels, question } = topic(g, q);
      return {
        q,
        prompt: question,
        choices: labels.map((label, i) => ({ label, value: i })),
      };
    },
    read: (g, x) => answer(g, { own: x }).own,
    result: (g, players, owner) => {
      const correct = players.find((p) => p.id === owner)?.pick;
      return players.map((p) => ({
        ...p,
        value: p.id === owner ? null : Number(correct === p.pick),
        detail: g.choices[p.pick].label,
        note:
          p.id === owner
            ? '房主的选择'
            : correct === p.pick
              ? '猜中了'
              : '猜错了',
      }));
    },
  },
  number: {
    hint: (g) => rules[g.config.rule] + '，最高分赢',
    setup: (g) => ({
      prompt: '你押哪个数？',
      choices: g.config.numbers.map((value) => ({
        label: String(value),
        value,
      })),
    }),
    read: (g, x) => answer(g, { pick: x }).pick,
    result: (g, players) => {
      const points = score(
        g.config.rule,
        players.map((p) => p.pick),
      );
      return players.map((p, i) => ({
        ...p,
        value: points[i],
        detail: '选了 ' + p.pick,
        note: points[i] + ' 分',
      }));
    },
  },
};
const daily = Object.entries(sports).map(([kind, s]) => ({
  kind: 'daily',
  metric: kind,
  id: 'daily-' + kind,
  title: s.title,
  desc: '每天比' + s.label + '，七天看胜场',
  unit: s.unit,
  official: true,
}));
const card = (g) => ({
  id: g.id,
  title: g.title,
  kind: g.kind,
  desc: engines[g.kind].hint(g),
  author: g.author,
  official: g.official,
  version: g.version,
});
export function parties({
  notifyInvite,
  db,
  all,
  get,
  run,
  user,
  ident,
  linked,
  key,
  now,
  game,
  arena,
  agents,
  handle,
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS friend_cards (owner TEXT PRIMARY KEY, card TEXT UNIQUE NOT NULL);
 CREATE TABLE IF NOT EXISTS parties (id TEXT PRIMARY KEY, owner TEXT NOT NULL, code TEXT UNIQUE, stamp TEXT, seq INTEGER, updated INTEGER, closed INTEGER DEFAULT 0, UNIQUE(owner,stamp));
 CREATE TABLE IF NOT EXISTS party_members (party TEXT, uid TEXT, since INTEGER, PRIMARY KEY(party,uid));
 CREATE INDEX IF NOT EXISTS party_person ON party_members(uid);
 CREATE TABLE IF NOT EXISTS party_proposals (party TEXT,uid TEXT,game TEXT, PRIMARY KEY(party,uid));
 CREATE TABLE IF NOT EXISTS party_rematches (party TEXT, seq INTEGER, uid TEXT, PRIMARY KEY(party,uid));
 CREATE TABLE IF NOT EXISTS party_invites (party TEXT, uid TEXT, PRIMARY KEY(party,uid));
 CREATE INDEX IF NOT EXISTS party_recipient ON party_invites(uid);
 CREATE TABLE IF NOT EXISTS party_rounds (party TEXT, seq INTEGER, spec TEXT, stamp TEXT, sealed INTEGER DEFAULT 0, PRIMARY KEY(party,seq), UNIQUE(party,stamp));
 CREATE TABLE IF NOT EXISTS party_moves (party TEXT, seq INTEGER, uid TEXT, pick INTEGER, PRIMARY KEY(party,seq,uid));
 `);
  const lookup = (id) =>
    get('SELECT * FROM parties WHERE id=? AND closed=0', id);
  const member = (id, uid) =>
    get('SELECT * FROM party_members WHERE party=? AND uid=?', id, uid);
  const members = (id) =>
    all(
      'SELECT p.id,p.name,p.avatar FROM party_members m JOIN people p ON p.id=m.uid WHERE party=? ORDER BY m.rowid',
      id,
    );
  const round = (id, n) =>
    get('SELECT * FROM party_rounds WHERE party=? AND seq=?', id, n);
  const duo = duoService({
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
  });
  const records = playRecords({
    db,
    all,
    run,
    now,
    board,
    scoreRound: (g, moves) => engines[g.kind].result(g, moves),
  });
  // Presence is advisory, scoped to a joined room and never persisted.
  const seen = new Map();
  function heartbeat(uid, id) {
    const k = id + '/' + uid;
    seen.delete(k);
    seen.set(k, Number(now()));
    if (seen.size > 4096) seen.delete(seen.keys().next().value);
  }
  const play = agentPlay({
    notifyOwner: notifyInvite,
    records,
    db,
    get,
    run,
    all,
    key,
    arena,
    user,
    linked,
    agents,
    invoke,
    duoFull,
  });
  // Remember only the reason, with no membership or room metadata.
  const recentCodes = new Map();
  function retire(value, message) {
    if (recentCodes.size >= 4096)
      recentCodes.delete(recentCodes.keys().next().value);
    recentCodes.set(value, { message, until: Number(now()) + 86400000 });
  }
  const newCode = () => {
    let value;
    do {
      value = key().slice(0, 12).toUpperCase();
    } while (
      recentCodes.has(value) ||
      get('SELECT 1 FROM parties WHERE code=?', value)
    );
    return value;
  };
  const code = (x) =>
    typeof x === 'string' ? x.replace(/[ -]/g, '').toUpperCase() : '';
  const active = (id) => {
    const p = typeof id === 'string' && lookup(id);
    ok(p, '房间已关闭或不存在', 404);
    return p;
  };
  function access(uid, id, owner = false) {
    const p = active(id);
    ok(owner ? p.owner === uid : member(id, uid), '请先加入房间', 403);
    return p;
  }
  function choices(uid) {
    const custom = all(
      "SELECT id FROM games WHERE live IS NOT NULL AND json_extract(live,'$.kind') IN ('know','clock','number') ORDER BY modified DESC",
    ).map((r) => game(r.id));
    const games = catalog
      .filter((g) => Object.hasOwn(engines, g.kind))
      .map(card);
    const c = get(
      "SELECT id,name FROM cards WHERE uid=? AND room IS NULL AND agent NOT IN ('local') AND NOT EXISTS (SELECT 1 FROM party_rounds WHERE json_extract(spec,'$.agentCard')=cards.id) ORDER BY rowid DESC LIMIT 1",
      uid,
    );
    if (c)
      games.unshift({
        kind: 'know',
        id: 'agent-' + c.id,
        title: c.name + ' 出的题',
        desc: '你先选答案，朋友来猜',
        author: c.name,
        official: false,
      });
    return [...games, ...custom.map(card), ...duoCards, ...daily];
  }
  function spec(uid, b, prev) {
    const gameForTwo = makeDuo(b, prev);
    if (gameForTwo) return gameForTwo;
    if (b.game === 'custom') {
      const name = line(b.question, 32);
      const g = validate({
        kind: 'know',
        title: '谁更懂我',
        desc: '猜猜我的选择',
        config: { theme: 0, prompt: name, a: line(b.a, 8), b: line(b.b, 8) },
      });
      return { ...g, id: 'custom', ...engines.know.setup(g) };
    }
    if (b.game === 'metric' || daily.some((d) => d.id === b.game)) {
      const d = daily.find((d) => d.id === b.game);
      const input = d
        ? { kind: d.metric }
        : {
            kind: 'custom',
            title: line(b.title, 24),
            unit: line(b.unit, 8),
            direction: b.direction,
          };
      const { id } = arena.command(uid, 'create', {
        ...input,
        mode: 'wins',
        stamp: 'party-' + key(),
      });
      const { spec } = arena.detail(id, uid);
      arena.command(uid, 'link', { id });
      return {
        kind: 'daily',
        id: b.game,
        title: spec.title,
        contest: id,
        unit: spec.unit,
        desc:
          '每天' +
          (spec.direction === 'low' ? '少' : '多') +
          '的人赢一天，七天比胜场',
      };
    }
    let g;
    if (typeof b.game === 'string' && b.game.startsWith('agent-')) {
      const c = get(
        'SELECT id,body FROM cards WHERE uid=? AND id=? AND room IS NULL',
        uid,
        b.game.slice(6),
      );
      ok(c, '这道题已失效');
      const data = JSON.parse(c.body);
      g = { ...data.game, id: b.game, agentCard: c.id };
    } else {
      ok(typeof b.game === 'string', '请选择玩法');
      g = game(b.game);
      ok(!b.version || b.version === g.version, '玩法已更新，请重选', 409);
    }
    ok(Object.hasOwn(engines, g.kind), '这款玩法还不支持房间');
    const engine = engines[g.kind];
    return { ...g, desc: engine.hint(g), ...engine.setup(g, prev?.q) };
  }
  function challenge(uid, p, b) {
    const stamp = line(b.stamp, 80);
    if (
      get('SELECT 1 FROM party_rounds WHERE party=? AND stamp=?', p.id, stamp)
    )
      return;
    ok(p.seq === b.seq, '已经换局了，请刷新', 409);
    // A new participant can reopen a finished timer without changing its seq.
    if (b.replay)
      ok(p.seq && round(p.id, p.seq).sealed, '这局还在进行，请先回房间', 409);
    const prev = p.seq && JSON.parse(round(p.id, p.seq).spec);
    // The protocol sequence must keep advancing to reject stale submissions.
    // Changing an untouched game should not count as playing an extra round.
    const played =
      prev &&
      (prev.kind === 'daily' ||
        get(
          'SELECT 1 FROM party_moves WHERE party=? AND seq=? LIMIT 1',
          p.id,
          p.seq,
        ));
    const roundNumber = prev
      ? (prev.roundNumber || p.seq) + (played ? 1 : 0)
      : 1;
    const g = { ...spec(uid, b, prev), roundNumber };
    if (g.duo)
      ok(members(p.id).length <= 2, '这个玩法只限两人，请另开双人房', 409);
    run(
      'INSERT INTO party_rounds(party,seq,spec,stamp) VALUES(?,?,?,?)',
      p.id,
      p.seq + 1,
      JSON.stringify(g),
      stamp,
    );
    run(
      'UPDATE parties SET seq=seq+1,updated=? WHERE id=?',
      Number(now()),
      p.id,
    );
    run('DELETE FROM party_rematches WHERE party=?', p.id);
    run('DELETE FROM party_proposals WHERE party=?', p.id);
    duo.open(p, g);
  }
  function index(p, uid) {
    const team = members(p.id),
      g = p.seq && JSON.parse(round(p.id, p.seq).spec);
    return {
      id: p.id,
      seq: p.seq,
      owner: ident(user(p.owner)),
      team:
        team
          .filter((x) => x.id !== uid)
          .map((x) => x.name)
          .join('、') || '等朋友加入',
      count: team.length,
      title: g?.title || '一起选个游戏',
      kind: g?.kind || '',
      done: !!get(
        'SELECT 1 FROM party_moves WHERE party=? AND seq=? AND uid=?',
        p.id,
        p.seq,
        uid,
      ),
    };
  }
  function list(uid) {
    return all(
      'SELECT p.* FROM parties p JOIN party_members m ON m.party=p.id WHERE m.uid=? AND p.closed=0 ORDER BY p.updated DESC,p.rowid DESC',
      uid,
    ).map((p) => {
      const item = index(p, uid);
      if (!item.seq || item.kind === 'daily') return item;
      const r = round(p.id, p.seq);
      const v = board(p, r, uid);
      return {
        ...item,
        sealed: v.sealed,
        played: v.played.length,
        result:
          v.result ||
          (v.sealed
            ? '已结束'
            : item.count < 2
              ? ''
              : v.done
                ? '等朋友完成'
                : '轮到你了'),
      };
    });
  }
  function dailyState(uid, g) {
    const c = arena.find(g.contest);
    if (!c || c.closed) return { closed: true };
    if (
      !get(
        'SELECT 1 FROM seats WHERE contest=? AND uid=? AND ended IS NULL',
        g.contest,
        uid,
      )
    )
      return { eligible: arena.weekly.open(g.contest) && !!c.access };
    const {
      spec,
      today,
      week,
      standings,
      tracking,
      readOnly,
      latest,
      plans,
      automation,
    } = arena.detail(g.contest, uid);
    const own = today.board.find((x) => x.id === uid);
    return {
      joined: true,
      host: c.owner === uid,
      summary: reportLine(spec, today, uid),
      chase: chase(spec, today, uid),
      day: today.day,
      week,
      board: today.board,
      standings,
      tracking,
      readOnly,
      latest,
      plans,
      automation,
      zone: arena.clock().zone,
      revision: own?.revision || 0,
    };
  }
  function board(p, r, uid) {
    const g = JSON.parse(r.spec);
    if (g.kind === 'daily') return { g, daily: dailyState(uid, g) };
    const moves = all(
      'SELECT p.id,p.name,m.pick FROM party_moves m JOIN people p ON m.uid=p.id WHERE party=? AND seq=? ORDER BY m.rowid',
      p.id,
      r.seq,
    );
    if (g.duo) return duo.board(p, r, uid, g, moves);
    const own = moves.find((x) => x.id === uid);
    const canSee = own && (g.kind === 'clock' || r.sealed);
    const scores = rank(engines[g.kind].result(g, moves, p.owner));
    const rows = scores
      .filter((x) => x.id === uid || canSee)
      .map((x) => ({
        id: x.id,
        name: x.id === uid ? '你' : x.name,
        detail: x.detail,
        note: canSee || g.kind === 'clock' ? x.note : '已选好',
        place: canSee && moves.length > 1 ? x.place : null,
      }));
    const leaders = scores.filter((x) => x.place === 1);
    let result = '';
    if (g.kind === 'clock' && own)
      result =
        moves.length === 1
          ? errorMs(g, { ms: own.pick }) === 0
            ? '正好停住了！'
            : '差 ' + errorMs(g, { ms: own.pick }) + ' 毫秒'
          : leaders.map((x) => (x.id === uid ? '你' : x.name)).join('、') +
            (leaders.length > 1 ? ' 并列第一' : ' 领先');
    if (r.sealed && own) {
      if (g.kind === 'know')
        result =
          scores.filter((x) => x.value === 1).length +
          ' 人猜中' +
          (uid === p.owner ? '了你的选择' : '了房主的选择');
      else if (
        g.kind === 'number' &&
        g.config.rule === 'solo' &&
        moves.every((m) =>
          moves.some((other) => m.id !== other.id && other.pick === m.pick),
        )
      )
        result = '都撞号了，平局';
      else
        result =
          leaders.length === 1 && leaders[0].id === uid
            ? '你赢了'
            : leaders.map((x) => (x.id === uid ? '你' : x.name)).join('、') +
              (leaders.length > 1 ? ' 并列第一' : ' 赢了');
    }
    let difference = '';
    if (
      g.kind === 'number' &&
      own &&
      r.sealed &&
      leaders.length === 1 &&
      scores.length > 1
    ) {
      const first = leaders[0];
      const mine = scores.find((x) => x.id === uid);
      difference =
        mine === first
          ? (scores.length === 2 ? '你领先 ' : '你领先第二名 ') +
            (first.value - scores[1].value) +
            ' 分'
          : '你落后 ' + (first.value - mine.value) + ' 分';
    }
    return {
      g,
      difference,
      rows,
      played: moves.map((x) => x.id),
      done: !!own,
      sealed: !!r.sealed,
      result,
    };
  }
  function seal(p) {
    if (!p.seq) return;
    const players = members(p.id);
    const n = players.length;
    if (
      n >= 2 &&
      get(
        'SELECT COUNT(*) n FROM party_moves WHERE party=? AND seq=?',
        p.id,
        p.seq,
      ).n === n
    ) {
      const result = run(
        'UPDATE party_rounds SET sealed=1 WHERE party=? AND seq=? AND sealed=0',
        p.id,
        p.seq,
      );
      if (result.changes) {
        records.finish(p);
        // Send only a refresh signal. The regular room read controls visibility.
        for (const player of players) notifyInvite?.(player.id);
      }
    }
  }
  function detail(uid, p, withHistory = true) {
    const mine = member(p.id, uid);
    const friends = all(
      'SELECT uid FROM party_invites WHERE party=?',
      p.id,
    ).map((x) => x.uid);
    const team = members(p.id);
    heartbeat(uid, p.id);
    const away = team.find(
      (x) => x.id !== uid && Number(now()) - seen.get(p.id + '/' + x.id) > 6500,
    );
    const current = p.seq ? board(p, round(p.id, p.seq), uid) : {};
    const proposals =
      !p.seq || current.sealed
        ? all('SELECT uid,game FROM party_proposals WHERE party=?', p.id)
        : [];
    const votes = proposals.filter((v) => v.game !== 'declined');
    const requests = current.sealed
      ? all(
          'SELECT uid FROM party_rematches WHERE party=? AND seq=?',
          p.id,
          p.seq,
        )
      : [];
    const past = !withHistory
      ? []
      : all(
          'SELECT * FROM party_rounds WHERE party=? AND seq>=? AND seq<? ORDER BY seq DESC',
          p.id,
          mine.since,
          p.seq,
        )
          .filter((r) => r.sealed)
          .map((r) => {
            const v = board(p, r, uid);
            return {
              number: v.g.roundNumber || r.seq,
              game: v.g.id,
              title: v.g.title,
              summary: v.result || '已结束',
              rows: v.rows,
            };
          });
    return {
      id: p.id,
      seq: p.seq,
      owner: p.owner,
      host: p.owner === uid,
      code: p.owner === uid ? p.code : '',
      invited: p.owner === uid ? friends : [],
      away: away?.name || '',
      declined: proposals.some((v) => v.uid === uid && v.game === 'declined'),
      vote: votes.find((v) => v.uid === uid)?.game || '',
      proposedGames:
        p.owner === uid
          ? [...new Set(votes.map((v) => v.game))].map((game) => ({
              id: game,
              title: catalog.find((g) => g.id === game)?.title,
            }))
          : [],
      proposals:
        p.owner === uid
          ? votes
              .map(
                (v) =>
                  team.find((t) => t.id === v.uid)?.name +
                  ' 想玩「' +
                  catalog.find((g) => g.id === v.game)?.title +
                  '」',
              )
              .join(' · ')
          : '',
      requested: requests.some((x) => x.uid === uid),
      wantsMore: team
        .filter((x) => requests.some((r) => r.uid === x.id))
        .map((x) => x.name)
        .join('、'),
      team,
      past,
      ...current,
    };
  }
  function duoFull(p) {
    const current = p.seq && round(p.id, p.seq);
    return !!(
      current &&
      JSON.parse(current.spec).duo &&
      (current.sealed || members(p.id).length >= 2)
    );
  }
  function home(uid) {
    const me = user(uid);
    const edges = all(
      'SELECT * FROM connections WHERE a=? OR b=?',
      uid,
      uid,
    ).map((x) => ({
      ...ident(user(x.a === uid ? x.b : x.a)),
      status: x.accepted ? 'friend' : x.a === uid ? 'sent' : 'pending',
    }));
    return {
      ...baseHome(uid),
      me,
      edges,
      invites: invitations(uid),
    };
  }
  function invitations(uid) {
    return all(
      'SELECT p.* FROM parties p JOIN party_invites i ON i.party=p.id WHERE i.uid=? AND p.closed=0',
      uid,
    )
      .filter((p) => !duoFull(p))
      .map((p) => {
        const { id, owner, title, count } = index(p, uid);
        return { id, owner, title, count };
      });
  }
  function baseHome(uid) {
    const arenaHome = arena.home(uid, null, true);
    return {
      rooms: list(uid),
      games: choices(uid),
      agent: agents.link(uid) || null,
      social: arenaHome.social,
      ...play.controls(uid),
      leagues: arenaHome.live.map((x) => ({
        id: x.id,
        title: x.spec.title,
        summary: x.summary,
        tracking: x.tracking,
        unit: x.spec.unit,
      })),
    };
  }
  function invite(uid, p, ids) {
    ok(Array.isArray(ids), '请选择好友');
    if (ids.length) ok(!duoFull(p), '双人局已满，请等房主开下一局', 409);
    for (const id of ids) {
      ok(
        typeof id === 'string' && linked(uid, id)?.accepted,
        '只能点名邀请好友',
        403,
      );
      if (
        !member(p.id, id) &&
        run('INSERT OR IGNORE INTO party_invites VALUES(?,?)', p.id, id).changes
      )
        notifyInvite?.(id);
    }
  }
  function invoke(me, b) {
    const uid = me.id,
      op = b.op;
    let id = b.id;
    if (op === 'inbox') {
      if (typeof b.watch === 'string' && member(b.watch, uid))
        heartbeat(uid, b.watch);
      return { invites: invitations(uid) };
    }
    if (op === 'friends') {
      const data = home(uid);
      const { peers } = records.tallies(uid);
      for (const room of data.rooms)
        room.withFriends = members(room.id)
          .map((m) => m.id)
          .filter((id) =>
            data.edges.some((f) => f.id === id && f.status === 'friend'),
          );
      for (const friend of data.edges)
        if (friend.status === 'friend') friend.duel = peers.get(friend.id);
      return data;
    }
    if (op === 'records') {
      const data = home(uid);
      return { ...data, records: records.page(uid, b, data.games, data.edges) };
    }
    // Losing a seat while watching is a normal state transition. A direct
    // request to open a room still has to pass the usual access checks.
    if (op === 'room' && b.watch === true) {
      const p = typeof id === 'string' && lookup(id);
      return {
        ...home(uid),
        room: p && member(id, uid) ? detail(uid, p) : null,
      };
    }
    // Public links preview a game, never a shared room or an account.
    if (op === 'try-number') {
      const spec = game('number');
      return { ...home(uid), trial: engines.number.setup(spec) };
    }
    if (op === 'friend-card') {
      run(
        'INSERT OR IGNORE INTO friend_cards(owner,card) VALUES(?,?)',
        uid,
        key(),
      );
      return {
        ...home(uid),
        friendCard: get('SELECT card FROM friend_cards WHERE owner=?', uid)
          .card,
      };
    }
    if (op === 'withdraw-card') {
      run(
        'DELETE FROM friend_cards WHERE owner=? AND card=?',
        uid,
        line(b.card, 32),
      );
      return home(uid);
    }
    if (op === 'see-friend' || op === 'ask-friend') {
      const owner =
        typeof b.card === 'string' &&
        get('SELECT owner FROM friend_cards WHERE card=?', b.card)?.owner;
      ok(owner, '好友卡已失效，请朋友重新分享', 404);
      const self = owner === uid;
      if (op === 'ask-friend') {
        ok(!self, '这是你自己的好友卡');
        handle('friend', { id: owner }, me);
      }
      const edge = linked(uid, owner);
      const status = self
        ? 'self'
        : edge?.accepted
          ? 'friend'
          : !edge
            ? 'new'
            : edge.a === uid
              ? 'sent'
              : 'pending';
      // Only the displayed nickname is shared. No account, friend code or room list.
      return { ...home(uid), contact: { name: user(owner).name, status } };
    }
    if (op === 'create' || op === 'first-number') {
      const stamp = line(b.stamp, 80);
      id = get(
        'SELECT id FROM parties WHERE owner=? AND stamp=?',
        uid,
        stamp,
      )?.id;
      if (!id) {
        id = key();
        run(
          'INSERT INTO parties(id,owner,code,stamp,seq,updated) VALUES(?,?,?,?,0,?)',
          id,
          uid,
          newCode(),
          stamp,
          Number(now()),
        );
        run('INSERT INTO party_members VALUES(?,?,1)', id, uid);
        if (op === 'first-number') {
          challenge(uid, active(id), { game: 'number', stamp, seq: 0 });
          return invoke(me, { op: 'play', id, seq: 1, value: b.value });
        }
        if (b.game) challenge(uid, active(id), { ...b, seq: 0 });
        invite(uid, active(id), b.friends || []);
      }
    } else if (op === 'preview' || op === 'enter' || op === 'join-number') {
      const p = b.code
        ? get('SELECT * FROM parties WHERE code=? AND closed=0', code(b.code))
        : active(id);
      if (!p && b.code) {
        const previous = recentCodes.get(code(b.code));
        if (previous?.until > Number(now())) ok(false, previous.message, 404);
      }
      ok(
        p &&
          (member(p.id, uid) ||
            b.code ||
            get(
              'SELECT 1 FROM party_invites WHERE party=? AND uid=?',
              p.id,
              uid,
            )),
        b.code && b.typed
          ? '没找到房间，请核对房间码'
          : '邀请已失效，请向房主要新链接',
        404,
      );
      id = p.id;
      // Bind a one-tap answer to the precise round shown on the invitation.
      // Both transports run invoke in a single transaction. A failed play
      // also rolls back the nickname, seat and invitation consumption.
      if (op === 'join-number') {
        ok(
          p.seq && b.seq === p.seq && b.id === id,
          '已换局，请重新查看邀请',
          409,
        );
        const current = round(id, p.seq);
        const spec = JSON.parse(current.spec);
        ok(
          spec.id === 'number' && spec.kind === 'number',
          '请先查看这局的规则',
          409,
        );
        // A retry after a lost response may already have sealed the game.
        // play accepts only a replay of the same stored move in that case.
        ok(
          !current.sealed || member(id, uid),
          '这局已经揭晓，请重新查看邀请',
          409,
        );
      }
      if (!member(id, uid)) {
        ok(!duoFull(p), '这是双人局，座位已满或已经揭晓', 409);
        if (op === 'preview') {
          const { owner, title, count } = index(p, uid);
          const current = p.seq && round(id, p.seq);
          const spec = current && JSON.parse(current.spec);
          return {
            preview: {
              owner,
              title,
              count,
              id,
              rule: spec?.desc || '',
              number: spec?.kind === 'number',
              hand:
                spec?.id === 'number' &&
                spec.kind === 'number' &&
                !current.sealed
                  ? { seq: p.seq, choices: spec.choices }
                  : null,
              // Joining a timer reopens it. A sealed blind round stays private.
              waitNext:
                !!current?.sealed && ['number', 'know'].includes(spec.kind),
            },
            me: user(uid),
          };
        }
        if (b.name) handle('profile', { name: b.name, avatar: me.avatar }, me);
        run('INSERT INTO party_members VALUES(?,?,?)', id, uid, p.seq || 1);
        // A timer challenge stays open when another friend follows the invitation.
        if (p.seq && JSON.parse(round(id, p.seq).spec).kind === 'clock')
          run(
            'UPDATE party_rounds SET sealed=0 WHERE party=? AND seq=?',
            id,
            p.seq,
          );
        run('DELETE FROM party_invites WHERE party=? AND uid=?', id, uid);
        run('UPDATE parties SET updated=? WHERE id=?', Number(now()), id);
      }
      if (op === 'join-number')
        return invoke(me, { op: 'play', id, seq: p.seq, value: b.value });
    } else if (op === 'decline') {
      run(
        'DELETE FROM party_invites WHERE party=? AND uid=?',
        line(id, 32),
        uid,
      );
      id = null;
    } else if (
      op === 'friend' ||
      op === 'profile' ||
      op === 'confirm-device' ||
      op === 'unpair'
    ) {
      if (op === 'confirm-device') handle(op, { code: b.code }, me);
      else handle(op, b, me);
      id = b.room;
    } else if (op === 'invite-right' || op === 'decide-plan') {
      id = play.manage(uid, b);
    } else if (op === 'social') {
      arena.command(uid, 'social', { on: b.on === true });
      id = null;
    } else if (
      op === 'race' ||
      op === 'record' ||
      op === 'stop-race' ||
      op === 'plans' ||
      op === 'track' ||
      op === 'enroll'
    ) {
      let race = b.contest;
      if (id) {
        const p = access(uid, id);
        ok(b.seq === p.seq && p.seq, '已经换局了', 409);
        const g = JSON.parse(round(id, p.seq).spec);
        ok(g.kind === 'daily', '请打开每日赛');
        race = g.contest;
        if (op === 'enroll')
          arena.command(uid, 'join', {
            id: race,
            access: arena.find(race)?.access,
          });
      } else ok(op !== 'enroll', '请从房间加入比赛');
      ok(typeof race === 'string', '比赛无效');
      if (op === 'stop-race') {
        const { owner } = arena.detail(race, uid);
        arena.command(uid, owner.id === uid ? 'end' : 'leave', { id: race });
        return { ...home(uid), room: null };
      }
      if (op === 'record')
        arena.command(uid, 'record', {
          id: race,
          day: b.day,
          todayOnly: b.todayOnly === true,
          value: b.value,
          revision: b.revision,
        });
      if (op === 'plans')
        arena.command(uid, 'plans', { id: race, plans: b.plans });
      if (op === 'track')
        arena.command(uid, 'track', {
          id: race,
          on: b.on === true,
          readOnly: b.readOnly !== false,
        });
      if (!id) {
        const { spec } = arena.detail(race, uid);
        const g = {
          contest: race,
          id: 'daily-' + spec.kind,
          title: spec.title,
          unit: spec.unit,
          kind: 'daily',
        };
        return { ...home(uid), race: { g, daily: dailyState(uid, g) } };
      }
    } else if (op !== 'home') {
      const p = access(
        uid,
        id,
        ['next', 'invite', 'rotate', 'decline-game'].includes(op),
      );
      if (op === 'decline-game') {
        ok(
          b.seq === p.seq && (!p.seq || round(p.id, p.seq).sealed),
          '对局已经变化，请重新查看',
          409,
        );
        ok(['clock', 'number', 'know'].includes(b.game), '请重新选择玩法');
        run(
          "UPDATE party_proposals SET game='declined' WHERE party=? AND game=?",
          p.id,
          b.game,
        );
      } else if (op === 'suggest-game') {
        ok(
          p.owner !== uid && (p.seq === b.seq || (!p.seq && b.seq == null)),
          '请在选游戏时提议',
          409,
        );
        if (p.seq) {
          const ended = round(p.id, p.seq);
          ok(ended.sealed, '请等这一局结束', 409);
          ok(
            member(p.id, uid).since <= p.seq &&
              get(
                'SELECT 1 FROM party_moves WHERE party=? AND seq=? AND uid=?',
                p.id,
                p.seq,
                uid,
              ),
            '仅本局房客可以提议',
            403,
          );
          ok(b.game !== JSON.parse(ended.spec).id, '请直接提议再来一局');
          if (b.game)
            run(
              'DELETE FROM party_rematches WHERE party=? AND uid=?',
              p.id,
              uid,
            );
        }
        ok(['', 'clock', 'number', 'know'].includes(b.game), '请重新选择玩法');
        if (b.game)
          run(
            'INSERT OR REPLACE INTO party_proposals VALUES(?,?,?)',
            p.id,
            uid,
            b.game,
          );
        else
          run('DELETE FROM party_proposals WHERE party=? AND uid=?', p.id, uid);
      } else if (op === 'suggest-again') {
        ok(
          p.owner !== uid && member(p.id, uid).since <= p.seq,
          '仅本局房客可以提议',
          403,
        );
        ok(
          p.seq && p.seq === b.seq && round(p.id, p.seq).sealed,
          '这一局还没有结束或已经换局',
          409,
        );
        ok(
          get(
            'SELECT 1 FROM party_moves WHERE party=? AND seq=? AND uid=?',
            p.id,
            p.seq,
            uid,
          ),
          '仅本局房客可以提议',
          403,
        );
        ok(typeof b.on === 'boolean', '请指定是否提议');
        if (b.on)
          run('DELETE FROM party_proposals WHERE party=? AND uid=?', p.id, uid);
        if (b.on)
          run(
            'INSERT OR REPLACE INTO party_rematches VALUES(?,?,?)',
            p.id,
            p.seq,
            uid,
          );
        else
          run('DELETE FROM party_rematches WHERE party=? AND uid=?', p.id, uid);
      } else if (op === 'next') challenge(uid, p, b);
      else if (op === 'invite') invite(uid, p, b.friends);
      else if (op === 'rotate') {
        run('UPDATE parties SET code=? WHERE id=?', newCode(), id);
        retire(p.code, '房间码已更新，请向房主要新码');
      } else if (op === 'delegate') duo.delegate(p, uid, b);
      else if (op === 'leave') {
        duo.leave(p, uid);
        run(
          'DELETE FROM party_rematches WHERE party=? AND (uid=? OR ?=?)',
          id,
          uid,
          p.owner,
          uid,
        );
        run(
          'DELETE FROM party_proposals WHERE party=? AND (uid=? OR ?=?)',
          id,
          uid,
          p.owner,
          uid,
        );
        if (p.owner === uid) {
          run('UPDATE parties SET closed=1,code=NULL WHERE id=?', id);
          retire(p.code, '房间已解散，邀请已失效');
          run('DELETE FROM party_invites WHERE party=?', id);
        } else {
          run('DELETE FROM party_members WHERE party=? AND uid=?', id, uid);
          if (p.seq && !round(id, p.seq).sealed)
            run(
              'DELETE FROM party_moves WHERE party=? AND seq=? AND uid=?',
              id,
              p.seq,
              uid,
            );
          seal(p);
        }
        id = null;
      } else if (op === 'play') {
        ok(p.seq === b.seq && p.seq, '房主换游戏了，请刷新', 409);
        const r = round(id, p.seq),
          g = JSON.parse(r.spec);
        if (g.duo) {
          duo.play(p, uid, b);
          return { ...home(uid), room: detail(uid, p) };
        }
        ok(Object.hasOwn(engines, g.kind), '请从每日赛记录');
        const value = engines[g.kind].read(g, b.value);
        const prior = get(
          'SELECT pick FROM party_moves WHERE party=? AND seq=? AND uid=?',
          id,
          p.seq,
          uid,
        );
        if (!prior) {
          ok(!r.sealed, '本局已揭晓，请等下一局', 409);
          run('INSERT INTO party_moves VALUES(?,?,?,?)', id, p.seq, uid, value);
          seal(p);
          run('UPDATE parties SET updated=? WHERE id=?', Number(now()), id);
        } else ok(value === prior.pick, '这一局已提交，等下一局吧', 409);
      } else ok(op === 'room', '未知操作', 404);
    } else id = null;
    return { ...home(uid), room: id ? detail(uid, access(uid, id)) : null };
  }
  return {
    invoke,
    list,
    summary: records.summary,
    tallies: records.tallies,
    play,
    duoAgent: duo.agentAction,
    video: duo.video,
    close: duo.close,
    numberChoices: () => [...game('number').config.numbers],
    tableRoom: (uid, id) => detail(uid, access(uid, id), false),
  };
}
