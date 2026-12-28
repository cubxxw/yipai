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
export function agentPage(state) {
  const agent = state.agent;
  const policy =
    '<p>连接后，Agent 可以给你出题、提交私有草稿，查看自己猜对了没有。只有你点了代猜，它才能看到那一局的题目、替你回答。二选一的对错足以推知答案。</p>';
  panel(
    '我的 Agent',
    '<p>小拍只用本机的选图记录猜下一题，第一次盲猜。朋友答完才能看到这局的答案。</p>' +
      (state.canCompose
        ? (agent
            ? '<h3>' +
              esc(agent.name) +
              ' 已连接</h3>' +
              policy +
              b('unpair', '断开连接', 'soft full')
            : '<h3>接入个人 Agent</h3>' +
              policy +
              '<input id="botName" aria-label="Agent 名字" placeholder="Agent 名字" maxlength="12" autocomplete="off">' +
              b('pair', '生成本机连接密钥', 'soft full')) +
          '<p>也可以让本机 Codex 出题并押注。只发送出题要求，会使用你的 Codex 额度。</p>' +
          b('prepare', '让 Codex 出一题', 'primary full')
        : '<p>请在主机上连接个人 Agent。</p>'),
  );
}
export async function agentAction(action, state, refresh, home, button) {
  if (action === 'agent') return agentPage(state);
  if (action === 'pair') {
    const name = $('#botName').value;
    const data = await request('pair', { name });
    state.agent = { name: data.name };
    panel(
      '连接 ' + name,
      '<p>密钥只显示一次。复制后在一拍项目目录运行下面的命令，再把 node mcp.mjs 添加到你的 MCP 客户端。</p><pre>pbpaste | node mcp.mjs pair</pre><p>请勿把密钥发给聊天机器人。完成后清空剪贴板。随时可以断开。</p><input type="password" readonly id="agentKey" aria-label="连接密钥">' +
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
