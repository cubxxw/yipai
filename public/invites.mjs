import { esc, b, ic, panel, request } from './ui.mjs';
import { isGuess } from './shared/registry.mjs';

export function inviteText(room) {
  if (!room) return '一拍';
  const g = room.game;
  if (g.kind === 'clock')
    return (
      '我停在了 ' +
      (room.players[0].answer.ms / 1000).toFixed(3) +
      ' 秒，你能更接近 ' +
      g.config.seconds +
      ' 秒吗？'
    );
  if (isGuess(g))
    return room.predicted
      ? '我的 Agent 已经猜了。你觉得我会选哪张？'
      : '我选好了，猜猜我选了哪张？';
  if (g.kind === 'steps')
    return (
      room.params.day +
      ' · 一起比比' +
      { steps: '步数', walk: '步行时长', sport: '运动时长', read: '阅读时长' }[
        g.config.metric
      ] +
      '？'
    );
  return '一起玩「' + g.title + '」';
}
export async function offerLink(path, wifi, room, valid, ready) {
  const local = location.hostname === '127.0.0.1' && !wifi;
  const data = ready || (await request('link', { path: '#/' + path, wifi }));
  if (!valid()) return;
  const isEntry = path.startsWith('entry/');
  const isRound = isEntry || path.startsWith('r/');
  const payload = {
    title: '一拍',
    text: data.race
      ? data.race.owner.name +
        ' 邀你比「' +
        data.race.spec.title +
        (data.race.spec.mode === 'together'
          ? '」。这周一起出门走走。'
          : data.race.spec.mode
            ? '」。从你加入起，比 7 天。'
            : '」。今天看排名，明早看谁赢。')
      : isEntry
        ? '一起参加每日比赛，加入后每天看排名。'
        : inviteText(isRound ? room : null),
    url: data.url,
  };
  const native =
    !!navigator.share && (!navigator.canShare || navigator.canShare(payload));
  if (!local && native) {
    try {
      await navigator.share(payload);
      return payload;
    } catch {
      // Cancelling the system share sheet should leave a usable copy link.
    }
  }
  if (!valid()) return;
  panel(
    path.startsWith('f/') ? '分享好友码' : isRound ? '邀请朋友' : '分享玩法',
    (isRound ? '<p class="challengeCopy">' + esc(payload.text) + '</p>' : '') +
      (local
        ? '<p>本机链接只能在这台电脑打开。开启后，同一 Wi-Fi 下的设备可访问大厅，直到退出服务。</p>' +
          b('wifi:' + path, ic('group') + '开启同一 Wi-Fi 扫码', 'primary full')
        : '<img class="qr" src="' +
          data.qr +
          '" alt="加入二维码"><p>' +
          (data.url.startsWith('https://')
            ? isEntry
              ? '朋友点链接或扫码就能加入。请只发给想邀请的人。'
              : '把链接发给朋友，或让对方扫码打开。'
            : '请连接同一 Wi-Fi，保持主机在线。') +
          '</p>') +
      '<input aria-label="邀请链接" readonly ' +
      (local ? 'hidden ' : '') +
      'value="' +
      esc(data.url) +
      '">' +
      b(
        'copy',
        ic('copy') + (local ? '复制本机链接' : '复制链接'),
        (local ? 'soft' : 'primary') + ' full',
      ) +
      (!local && native
        ? b('native', ic('share') + '系统分享', 'soft full')
        : ''),
  );
  return payload;
}
