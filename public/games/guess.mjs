import { topic } from '../shared/rules.mjs';
import { esc, img, ic } from '../ui.mjs';

export function renderGuess(root, g, params, finish, opponent) {
  const q = topic(g, params.q);
  const headline = opponent ? opponent + '会选哪个？' : '你会选哪个？';
  root.innerHTML =
    '<div class="ask blind"><h2>' +
    esc(headline) +
    '</h2><p>' +
    esc(q.question) +
    '</p>' +
    q.labels
      .map(
        (label, i) =>
          '<button class="choice" data-pick="' +
          i +
          '"><img alt="" src="' +
          img(params.q + '-' + i) +
          '"><b>' +
          esc(label) +
          '</b>' +
          ic('right') +
          '</button>',
      )
      .join('') +
    '</div>';
  root
    .querySelectorAll('[data-pick]')
    .forEach(
      (button, i) =>
        (button.onclick = () => finish(opponent ? { guess: i } : { own: i })),
    );
}

export function guessResult(room, uid, nick, shared) {
  const [owner, friend] = room.players;
  const { labels } = topic(room.game, room.params.q),
    pick = owner.answer.own,
    correct = friend?.answer.guess === pick;
  const ai = room.botGuess;
  const agent = esc(room.botName || 'Agent');
  const actor = room.guestAgent
    ? esc(room.guestAgent) + '（代猜）'
    : friend
      ? nick(friend)
      : '';
  const hit = ai === pick;
  let title = !friend
    ? '你选了' + esc(labels[pick])
    : actor + (correct ? '猜对了！' : '猜错了');
  if (ai != null) {
    title = !friend
      ? agent + (hit ? '猜中了！' : '猜错了')
      : correct === hit
        ? hit
          ? '都猜中了！'
          : '都没猜中'
        : correct
          ? actor + '赢了！'
          : agent + '赢了！';
  }
  const note = nick(owner) + '选了「' + esc(labels[pick]) + '」';
  const line = (name, i) =>
    '<div><span>' +
    name +
    '</span><b class="' +
    (pick === i ? 'hit' : 'miss') +
    '">' +
    esc(labels[i]) +
    (pick === i ? ' ✓' : ' ×') +
    '</b></div>';
  const detail =
    '<figure class="memory"><img src="' +
    img(room.params.q + '-' + pick) +
    '" alt="' +
    esc(labels[pick]) +
    '"></figure>' +
    '<div class="tally">' +
    (ai != null ? line(agent, ai) : '') +
    (friend ? line(actor, friend.answer.guess) : '') +
    '</div>' +
    (room.why && !friend ? '<p class="insight">' + esc(room.why) + '</p>' : '');
  return { title, note, detail };
}
