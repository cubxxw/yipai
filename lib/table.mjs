// An embedded table is a single seat, never a browser session or an Agent.
// The guest exists only after an intentional play. All actions use the same
// transaction, membership checks and scoring as the hall.
import { requireOK as ok } from '../public/shared/rules.mjs';

export function tables({
  db,
  run,
  get,
  hash,
  key,
  newGuest,
  hall,
  user,
  linked,
  handle,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS table_seats (
    digest TEXT PRIMARY KEY, uid TEXT NOT NULL UNIQUE REFERENCES people(id),
    room TEXT NOT NULL REFERENCES parties(id), source TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
  )`);
  const getSeat = (digest) =>
    get('SELECT * FROM table_seats WHERE digest=?', digest);
  const target = (room, peer) => hash('opponent/' + room + '/' + peer);
  function relationship(me, peer) {
    const edge = linked(me, peer);
    return !edge
      ? 'none'
      : edge.accepted
        ? 'friend'
        : edge.a === me
          ? 'sent'
          : 'pending';
  }
  function present(me, room) {
    ok(
      room.g?.id === 'number' && room.g.kind === 'number',
      '这间房换了玩法，请回大厅查看。',
      409,
    );
    const result = room.sealed && room.done;
    const peer =
      room.team.length === 2 && room.team.find((p) => p.id !== me.id);
    return {
      phase: result ? 'result' : room.done ? 'waiting' : 'pick',
      seq: room.seq,
      roundNumber: room.g.roundNumber || room.seq,
      host: room.host,
      count: room.team.length,
      me: me.name,
      rule: room.g.desc,
      choices: room.g.choices.map((c) => c.value),
      ...(room.host && room.team.length === 1 ? { invite: room.code } : {}),
      ...(peer ? { peer: peer.name } : {}),
      ...(result
        ? {
            result: room.result,
            difference: room.difference,
            scores: room.rows
              .map((r) => ({
                mine: r.id === me.id,
                name: r.name,
                score: r.note,
                pick: r.detail,
              }))
              .sort((a, b) => Number(b.mine) - Number(a.mine)),
            ...(peer
              ? {
                  friend: relationship(me.id, peer.id),
                  opponent: target(room.id, peer.id),
                }
              : {}),
          }
        : {}),
    };
  }
  // Preview deliberately excludes the host's move, stable account IDs, other
  // rooms, friend codes and the recipient's eventual private seat.
  function preview(invite) {
    if (!invite)
      return {
        phase: 'start',
        seq: 0,
        choices: hall.numberChoices(),
        rule: '不同各得牌面分，撞号都得 0 分',
      };
    ok(
      typeof invite === 'string' && /^[A-F0-9]{12}$/.test(invite),
      '请检查邀请。',
    );
    const { preview: p } = hall.invoke(
      { id: 'card-preview' },
      { op: 'preview', code: invite },
    );
    ok(p.hand, '本局已揭晓或玩法不同。请让房主开一局别撞号。', 409);
    ok(
      p.count === 1,
      '已有玩家接局。请回原卡或已加入的网页继续，别重复入座。',
      409,
    );
    return {
      phase: 'join',
      seq: p.hand.seq,
      ref: hash('preview/' + p.id),
      peer: p.owner.name,
      rule: p.rule,
      choices: p.hand.choices.map((c) => c.value),
    };
  }
  function invoke(token, b) {
    const { op, invite = '', seq, value } = b;
    ok(
      [
        'view',
        'pick',
        'next',
        'request',
        'accept',
        'decline',
        'cancel',
        'leave',
      ].includes(op),
      '未知卡片操作',
    );
    const digest = hash('table/' + token);
    const seat = getSeat(digest);
    if (!seat) {
      ok(op === 'view' || op === 'pick', '这张卡还没有加入房间。', 409);
      const before = preview(invite);
      if (op === 'view') return before;
      ok(
        seq === before.seq && b.ref === before.ref,
        '已换局，请重新选牌。',
        409,
      );
      ok(before.choices.includes(value), '选一张牌');
      const me = newGuest();
      const id = invite
        ? get('SELECT id FROM parties WHERE code=? AND closed=0', invite).id
        : null;
      const { room } = hall.invoke(
        me,
        invite
          ? { op: 'join-number', code: invite, id, seq, value }
          : { op: 'first-number', stamp: key(), value },
      );
      run(
        'INSERT INTO table_seats(digest,uid,room,source) VALUES(?,?,?,?)',
        digest,
        me.id,
        room.id,
        hash(invite),
      );
      return present(me, room);
    }
    ok(!seat.revoked, '这张卡已退出，请重新开一张卡。', 410);
    ok(
      seat.source === hash(invite),
      '此卡已经绑定另一场邀请，请新建卡片。',
      409,
    );
    const me = user(seat.uid),
      id = seat.room;
    const read = () => hall.tableRoom(me.id, id);
    const room = read();
    if (op === 'view') return present(me, room);
    if (op === 'leave') {
      hall.invoke(me, { op: 'leave', id });
      run('UPDATE table_seats SET revoked=1 WHERE digest=?', digest);
      return { phase: 'left' };
    }
    ok(
      room.g?.id === 'number' && room.g.kind === 'number',
      '房主换了玩法。',
      409,
    );
    if (op === 'pick' && seq === 0 && room.host && room.seq === 1) {
      // Safe retry if the first response was lost. Never reinterpret it as round two.
      hall.invoke(me, { op: 'play', id, seq: 1, value });
    } else {
      ok(room.seq === seq, '已换局，请刷新后重新选择。', 409);
      if (op === 'pick') hall.invoke(me, { op: 'play', id, seq, value });
      else {
        ok(room.sealed && room.done, '请等本局揭晓。', 409);
        if (op === 'next') {
          ok(room.host, '等房主开始下一局。', 403);
          hall.invoke(me, {
            op: 'next',
            id,
            game: 'number',
            seq,
            stamp: 'card-' + seq,
          });
        } else {
          const peer =
            room.team.length === 2 && room.team.find((p) => p.id !== me.id);
          ok(
            peer && target(id, peer.id) === b.opponent,
            '对手已变化，请重新查看。',
            409,
          );
          const required = {
            request: 'none',
            accept: 'pending',
            decline: 'pending',
            cancel: 'sent',
          };
          ok(
            relationship(me.id, peer.id) === required[op],
            '好友状态已变化，请刷新。',
            409,
          );
          handle(
            'friend',
            { id: peer.id, remove: op === 'decline' || op === 'cancel' },
            me,
          );
        }
      }
    }
    return present(me, read());
  }
  return { invoke, preview };
}
