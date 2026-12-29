import {
  esc,
  img,
  ic,
  b,
  panel,
  request,
  toast,
  copy,
  $,
  close,
} from './ui.mjs';
import { topic } from './shared/rules.mjs';

export function frontCard(card) {
  const { question, labels } = topic(card.game, card.q);
  return (
    '<section class="featured" aria-label="谁更懂你"><div class="duo">' +
    b(
      'agent',
      ic('star') + esc(card.name) + ' 已经猜好了' + ic('right'),
      'agentLine',
      '我的 Agent · ' + esc(card.name) + ' 已经猜好了',
    ) +
    '<h1>' +
    esc(question) +
    '</h1><p>选一张，看看你的 Agent 猜对没</p><div class="duoArt">' +
    labels
      .map(
        (x, i) =>
          '<button data-pick="' +
          i +
          '"><img alt="" src="' +
          img(card.q + '-' + i) +
          '"><strong>' +
          esc(x) +
          '</strong></button>',
      )
      .join('') +
    '</div></div></section>'
  );
}
export function devicePage(state) {
  if (state.agent) return agentPage(state);
  const contest = location.hash.startsWith('#/race/')
    ? state.arena.live.find((c) => c.id === location.hash.split('/')[2])
    : null;
  panel(
    '连接我的 Agent',
    '<p>把下面的请求交给自己的 Agent，再输入它给你的连接码。不要使用别人发来的码。</p>' +
      b('setup-agent', '复制接入请求', 'soft full') +
      '<input id="deviceCode" aria-label="一次性连接码" placeholder="输入 10 位连接码" autocomplete="off" autocapitalize="characters" maxlength="15">' +
      '<p>连接后可创作游戏和处理你委托的猜题。好友、比赛另行授权。</p>' +
      (contest
        ? '<label class="delegate"><input type="checkbox" id="withContest" value="' +
          esc(contest.id) +
          '" checked><span>一并跟踪「' +
          esc(contest.spec.title) +
          '」<small>可看排行、代记本人日总数和安排战报。</small></span></label>'
        : '') +
      b('confirm-device', '确认连接', 'primary full') +
      '<details class="previousWeeks"><summary>更多选项</summary><input aria-label="Agent 名称" id="deviceName" placeholder="我的助手" maxlength="12">' +
      b('manual-device', '使用旧版密钥连接', 'minor') +
      '</details>' +
      (!state.cloud ? b('prepare', '让 Codex 出一题', 'minor') : ''),
  );
}
export function agentPage(state, manual = false) {
  if (!state.agent && state.canPair && !manual) return devicePage(state);
  const agent = state.agent;
  const policy =
    '<p>配对后可创作游戏、出题和接收你委托的猜题。二选一的反馈能推知答案。比赛和好友需要另外授权。</p>';
  panel(
    '我的 Agent',
    '<p>小拍负责每天结算、整理排名和发站内战报。连接个人 Agent 后，可授权它查排名、安排汇报，还能代记你已提供的成绩。</p>' +
      (state.canPair
        ? (agent
            ? '<h3>' +
              esc(agent.name) +
              ' 已连接</h3>' +
              policy +
              '<p>发起或接局时可以一并授权跟赛。在「战报」里单独决定是否允许访问好友和游戏。</p>' +
              b('unpair', '断开连接', 'soft full')
            : '<h3>接入个人 Agent</h3>' +
              policy +
              '<input id="botName" aria-label="Agent 名字" placeholder="Agent 名字" maxlength="12" autocomplete="off">' +
              b(
                'pair',
                state.cloud ? '生成连接密钥' : '生成本机连接密钥',
                'soft full',
              )) +
          (state.cloud
            ? '<p>在自己的设备上运行一拍 MCP 客户端。连接后可随时撤销。</p>'
            : '<p>也可以让本机 Codex 出题并押注。只发送出题要求，会使用你的 Codex 额度。</p>' +
              b('prepare', '让 Codex 出一题', 'primary full'))
        : '<p>请在主机上连接个人 Agent。</p>'),
  );
}
export async function agentAction(action, state, refresh, home, button) {
  if (action === 'setup-agent')
    return copy(
      '请帮我接入一拍 ' +
        location.origin +
        '。先查看 ' +
        location.origin +
        '/SKILL.md\n使用一拍的 yipai_connect 或本机客户端 connect，把一次性连接码给我，我自己在一拍确认。不要发送密钥。确认后，检查已授权比赛，用已有数据源同步本人日总数，按比赛计划私下发战报。复用已有调度，缺少能力就说明。只跟进我授权的场次，不替我邀请、留言或复赛。',
    );
  if (action === 'manual-device') return agentPage(state, true);
  if (action === 'confirm-device') {
    const contest = $('#withContest:checked')?.value;
    await request('confirm-device', {
      code: $('#deviceCode').value,
      name: $('#deviceName').value.trim(),
      contest,
    });
    close();
    if (location.hash === '#/connect') location.hash = '/reports';
    else await refresh();
    return toast(contest ? '已授权本场，等待首次同步' : '连接成功');
  }
  if (action === 'agent') return agentPage(state);
  if (action === 'pair') {
    const name = $('#botName').value;
    const data = await request('pair', { name });
    state.agent = (await request('boot')).agent;
    panel(
      '连接 ' + name,
      '<p>密钥只显示一次。复制后在一拍项目目录运行下面的命令，再把 node mcp.mjs 添加到你的 MCP 客户端。</p><pre>pbpaste | ' +
        (state.cloud ? 'YIPAI_URL=' + esc(location.origin) + ' ' : '') +
        'node mcp.mjs pair</pre>' +
        (state.cloud
          ? '<p>启动 MCP 时也要设置 YIPAI_URL=' +
            esc(location.origin) +
            '。</p>'
          : '') +
        '<p>请勿把密钥发给聊天机器人。完成后清空剪贴板。随时可以断开。</p><input type="password" readonly id="agentKey" aria-label="连接密钥">' +
        b('key', '复制密钥', 'primary full'),
    );
    $('#agentKey').value = data.token;
    return;
  }
  if (action === 'key') return copy($('#agentKey').value);
  if (action === 'unpair') {
    await request('unpair', {});
    close();
    await refresh();
    toast('已断开，原密钥已失效');
    return;
  }
  if (action === 'prepare') {
    button.textContent = 'Codex 正在出题…';
    try {
      await request('prepare', {});
      if (button.isConnected && $('#popup').open) {
        close();
        await home();
      } else toast('新题已送到首页');
    } finally {
      button.textContent = '让 Codex 出一题';
    }
  }
}
