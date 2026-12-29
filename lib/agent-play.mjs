import { line, requireOK as ok } from '../public/shared/rules.mjs';
import { duoCards, makeDuo } from './duo.mjs';
import { gameTitle, gameIds, guide } from './play-guide.mjs';

// Proposals have no seat or invitation. The hall creates both atomically only on approval.
export function agentPlay({
  notifyOwner,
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
}) {
  db.exec(`
 CREATE TABLE IF NOT EXISTS invite_rights(uid TEXT,agent TEXT,friend TEXT,PRIMARY KEY(uid,agent,friend));
 CREATE TABLE IF NOT EXISTS agent_plans(id TEXT PRIMARY KEY,uid TEXT,agent TEXT,stamp TEXT,request TEXT,state TEXT,party TEXT,UNIQUE(agent,stamp));
 CREATE INDEX IF NOT EXISTS agent_pending ON agent_plans(uid,state);
 CREATE TRIGGER IF NOT EXISTS drop_play_access AFTER DELETE ON access_social BEGIN
   DELETE FROM invite_rights WHERE uid=OLD.uid;
   UPDATE agent_plans SET state='cancelled',request='{}' WHERE uid=OLD.uid AND state='pending';
 END;
 CREATE TRIGGER IF NOT EXISTS drop_friend_play AFTER DELETE ON connections BEGIN
   DELETE FROM invite_rights WHERE (uid=OLD.a AND friend=OLD.b) OR (uid=OLD.b AND friend=OLD.a);
   UPDATE agent_plans SET state='cancelled',request='{}' WHERE state='pending' AND
    ((uid=OLD.a AND EXISTS(SELECT 1 FROM json_each(request,'$.friends') WHERE value=OLD.b)) OR
     (uid=OLD.b AND EXISTS(SELECT 1 FROM json_each(request,'$.friends') WHERE value=OLD.a)));
 END;`);
  const allowed = (uid, agent) =>
    all(
      'SELECT friend FROM invite_rights WHERE uid=? AND agent=?',
      uid,
      agent,
    ).map((r) => r.friend);
  const pending = (uid, agent) =>
    all(
      "SELECT * FROM agent_plans WHERE uid=? AND agent=? AND state='pending' ORDER BY rowid DESC",
      uid,
      agent,
    );
  function controls(uid) {
    const a = agents.link(uid);
    if (!a || !arena.social(uid, a))
      return { directFriends: [], playPlans: [], sentInvites: [] };
    return {
      directFriends: allowed(uid, a.id),
      // Only this connection, still-accessible rooms and current friends.
      // Never return the original question, answer or list of identifiers.
      sentInvites: all(
        `SELECT a.party, json_extract(a.request,'$.game') game, json_extract(a.request,'$.friends') friends
        FROM agent_plans a JOIN parties p ON p.id=a.party AND p.closed=0 AND p.owner=a.uid
        WHERE a.uid=? AND a.agent=? AND a.state='sent' ORDER BY a.rowid DESC LIMIT 5`,
        uid,
        a.id,
      ).flatMap((row) => {
        const ids = JSON.parse(row.friends);
        if (!ids.every((id) => linked(uid, id)?.accepted)) return [];
        const joined = ids.filter((id) =>
          get(
            'SELECT 1 FROM party_members WHERE party=? AND uid=?',
            row.party,
            id,
          ),
        ).length;
        return [
          {
            id: row.party,
            title: gameTitle(row.game),
            recipients: ids.map((id) => user(id).name).join('、'),
            progress:
              ids.length === 1
                ? joined
                  ? '已加入'
                  : '未加入'
                : joined + ' / ' + ids.length + ' 已加入',
          },
        ];
      }),
      playPlans: pending(uid, a.id).map((p) => {
        const req = JSON.parse(p.request);
        return {
          id: p.id,
          title: gameTitle(req.game),
          recipients: req.friends.map((id) => user(id).name).join('、'),
          ...(req.game === 'twist'
            ? {
                question: req.question,
                options: 'A · ' + req.a + '　B · ' + req.b,
                answer: req.correct === 0 ? 'A' : 'B',
                why: req.why,
              }
            : {}),
        };
      }),
    };
  }
  function discover(agent, b) {
    const { uid, id } = agent;
    if (!arena.social(uid, agent)) return guide(b, 'paired');
    if (b.destination !== undefined)
      return guide(
        b,
        'social',
        b.destination === 'records' ? { records: records.summary(uid) } : {},
      );
    const direct = allowed(uid, id);
    // Only finished rounds in which both friends actually played. Never load prompts or answers here.
    const common = all(
      `WITH shared AS (
     SELECT theirs.uid, json_extract(r.spec,'$.id') AS game,
       row_number() OVER(PARTITION BY theirs.uid ORDER BY r.rowid DESC) AS recent
     FROM party_moves mine JOIN party_moves theirs ON mine.party=theirs.party AND mine.seq=theirs.seq
     JOIN party_rounds r ON r.party=mine.party AND r.seq=mine.seq
     JOIN parties p ON p.id=r.party AND p.closed=0
     JOIN party_members m ON m.party=p.id AND m.uid=mine.uid AND m.since<=r.seq
     WHERE r.sealed=1 AND mine.uid=? AND theirs.uid<>mine.uid)
     SELECT uid,game FROM shared WHERE recent=1`,
      uid,
    );
    const friends = arena.friends(uid).map((f) => {
      const game = common.find((x) => x.uid === f.id)?.game;
      return {
        id: f.id,
        name: f.name,
        direct: direct.includes(f.id),
        ...(gameIds.includes(game)
          ? { last: { id: game, title: gameTitle(game) } }
          : {}),
      };
    });
    const inbox = all(
      `SELECT p.* FROM party_invites i JOIN parties p ON p.id=i.party WHERE i.uid=? AND p.closed=0 ORDER BY p.updated DESC`,
      uid,
    )
      .filter((p) => !duoFull(p))
      .map((p) => {
        const game = get(
          "SELECT json_extract(spec,'$.id') AS game FROM party_rounds WHERE party=? AND seq=?",
          p.id,
          p.seq,
        )?.game;
        return {
          from: user(p.owner).name,
          seq: p.seq,
          game: gameIds.includes(game) ? game : null,
          open: '/mini.html#join=' + p.id,
        };
      });
    const plans = pending(uid, id).map((p) => ({
      id: p.id,
      game: JSON.parse(p.request).game,
      state: 'pending',
      open: '/mini.html#connect',
    }));
    return guide(b, 'social', { friends, inbox, plans });
  }
  function receipt(p) {
    const { game, friends } = JSON.parse(p.request);
    const sent = p.state === 'sent';
    const open = sent ? '/mini.html#room=' + p.party : '/mini.html#connect';
    return {
      plan: p.id,
      state: p.state,
      game,
      recipients: friends,
      open,
      action: sent
        ? '已发出一拍站内邀请。对方是否接受以房间为准。'
        : p.state === 'pending'
          ? '还没发出。请本人到个人 Agent 查看收件人和玩法，确认或取消。'
          : '本人已取消，未发出邀请。',
    };
  }
  function send(p) {
    const req = JSON.parse(p.request);
    ok(
      agents.link(p.uid)?.id === p.agent &&
        arena.social(p.uid, { id: p.agent }),
      '授权已变，请重新连接',
      403,
    );
    ok(
      req.friends.every((id) => linked(p.uid, id)?.accepted),
      '好友关系已变，邀请未发出',
      409,
    );
    const { room } = invoke(user(p.uid), {
      op: 'create',
      stamp: key(),
      ...req,
    });
    run(
      "UPDATE agent_plans SET state='sent',party=? WHERE id=?",
      room.id,
      p.id,
    );
    return { ...p, state: 'sent', party: room.id };
  }
  function propose(agent, b) {
    const { uid, id } = agent;
    ok(
      arena.social(uid, agent),
      '请本人先在个人 Agent 打开好友与对局概况',
      403,
    );
    ok(gameIds.includes(b.game), '请选择发现页中可邀请的玩法');
    ok(
      b.send === undefined || typeof b.send === 'boolean',
      '请指定是否发出邀请',
    );
    ok(
      Array.isArray(b.friends) &&
        b.friends.length > 0 &&
        b.friends.every(
          (x) => typeof x === 'string' && x !== uid && linked(uid, x)?.accepted,
        ),
      '只能邀请本人已确认的一拍好友',
      403,
    );
    const friends = [...new Set(b.friends)].sort();
    ok(
      !duoCards.some((x) => x.id === b.game) || friends.length === 1,
      '这个玩法只适合两个人',
    );
    const data = { game: b.game, friends };
    if (b.game === 'twist') {
      const q = makeDuo({ ...b.challenge, game: 'twist' });
      Object.assign(data, {
        question: q.prompt,
        a: q.labels[0],
        b: q.labels[1],
        correct: q.correct,
        why: q.why,
      });
    } else ok(b.challenge === undefined, '只有加一关需要自定义题目');
    const stamp = line(b.stamp, 80);
    const request = JSON.stringify(data);
    const old = get(
      'SELECT * FROM agent_plans WHERE agent=? AND stamp=?',
      id,
      stamp,
    );
    if (old) {
      ok(old.request === request, '此编号已用于另一份邀请，请核对原请求', 409);
      return receipt(old);
    }
    // Another use of the same prompt must not silently promote a pending draft.
    const existing = get(
      "SELECT * FROM agent_plans WHERE agent=? AND request=? AND state='pending'",
      id,
      request,
    );
    ok(!existing, '相同邀请还在等本人确认，请打开个人 Agent 查看', 409);
    const p = { id: key(), agent: id, uid, request, state: 'pending' };
    run(
      "INSERT INTO agent_plans VALUES(?,?,?,?,?,'pending',NULL)",
      p.id,
      uid,
      id,
      stamp,
      request,
    );
    notifyOwner?.(uid);
    const rights = allowed(uid, id);
    return receipt(
      b.send === true && friends.every((x) => rights.includes(x)) ? send(p) : p,
    );
  }
  function manage(uid, b) {
    const a = agents.link(uid);
    ok(
      a && a.id === b.agent && arena.social(uid, a),
      '当前连接或授权已变化，请刷新',
      403,
    );
    if (b.op === 'invite-right') {
      ok(
        typeof b.friend === 'string' &&
          linked(uid, b.friend)?.accepted &&
          typeof b.on === 'boolean',
        '请确认好友',
        403,
      );
      if (b.on)
        run(
          'INSERT OR IGNORE INTO invite_rights VALUES(?,?,?)',
          uid,
          a.id,
          b.friend,
        );
      else
        run(
          'DELETE FROM invite_rights WHERE uid=? AND agent=? AND friend=?',
          uid,
          a.id,
          b.friend,
        );
      return;
    }
    const p = get(
      'SELECT * FROM agent_plans WHERE uid=? AND agent=? AND id=?',
      uid,
      a.id,
      line(b.plan, 32),
    );
    ok(p && typeof b.approve === 'boolean', '邀请已失效，请刷新', 409);
    if (p.state !== 'pending') {
      ok((p.state === 'sent') === b.approve, '已处理过这份邀请', 409);
      return p.party;
    }
    if (b.approve) return send(p).party;
    run("UPDATE agent_plans SET state='cancelled' WHERE id=?", p.id);
  }
  return { discover, propose, controls, manage };
}
