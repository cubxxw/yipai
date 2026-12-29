// Display local device times for past events, and explicit server time for plans.
function localTime(ms) {
  if (ms == null) return '';
  const d = new Date(ms);
  const pad = (n) => (n < 10 ? '0' : '') + n;
  return (
    d.getMonth() +
    1 +
    '/' +
    d.getDate() +
    ' ' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes())
  );
}
function relay(phase, me) {
  const plans = (phase.plans || []).map((p) => ({
    ...p,
    enabled: !!p.enabled,
    label: p.kind === 'progress' ? '今日进度' : '昨日结果',
  }));
  const active = plans
    .filter((p) => p.enabled)
    .sort((a, b) => (a.due + a.atTime).localeCompare(b.due + b.atTime));
  const next = active[0];
  const mine = phase.board?.find((p) => p.id === me.id);
  const state = phase.automation || {};
  const ready = phase.board?.length >= 2;
  return {
    plans,
    active: active.length,
    own: mine?.value ?? null,
    ready,
    summary: !next
      ? '定时战报已暂停'
      : !ready
        ? '等待第二人参赛'
        : phase.week?.state === 'closing'
          ? '等待本周结算'
          : (next.due === phase.day ? '今天' : next.due.slice(5)) +
            ' ' +
            next.atTime +
            ' · ' +
            next.label,
    status: !phase.tracking
      ? '未授权跟赛'
      : state.pending
        ? '待回执 ' + state.pending + ' 份'
        : state.lastAck
          ? '已有回执'
          : state.checked
            ? '已检查'
            : '待首次检查',
    checked: localTime(state.checked),
    synced: localTime(state.synced),
    ack: localTime(state.lastAck),
  };
}
function localOnly(origin) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(origin);
}
// This handoff is safe to inspect before pairing. No player, code or room data.
function connectionTask(origin) {
  return [
    '请帮我接入一拍，推荐一个现在能玩的双人游戏，再说说下一局怎么变。先不邀请任何人。',
    '有一拍工具时，用 yipai_discover 看玩法。需要配对且已有可信客户端时，用 yipai_connect，把 open 链接单独发给我，等我确认。不要索取密钥或登录码。',
    '使用 OpenAPI 时先调 yipai_games。只能读网页时，先查下面的公开玩法。没配对就告诉我，不能联网就把大厅链接给我。',
    origin + '/api/pa/games?players=2',
    origin + '/mini.html',
    '有命令行或 OpenAPI 工具时，接入说明见下方。不要自行安装软件。',
    origin + '/SKILL.md',
    '已有连接码时由我手动输入。',
    origin + '/mini.html#connect',
  ].join('\n');
}
function task(origin, id, me, daily) {
  const times = daily.relay.plans
    .filter((p) => p.enabled)
    .map((p) => p.atTime + ' ' + p.label)
    .join('、');
  return [
    '只在我的私聊跟进这一场一拍比赛，先核对站点与已配对玩家。',
    localOnly(origin)
      ? '本机联调 ' +
        origin +
        '，仅使用这台电脑上已经配对此站点的一拍客户端。无法访问就停止，不要创建任务。'
      : origin + '/SKILL.md',
    '调用 yipai_sync，ids 仅传 ' +
      JSON.stringify([id]) +
      '。若 me 不等于 ' +
      me.id +
      ' 或无本场授权，停止。没有原生工具时只用已配对的一拍客户端，未连接请说明，不索取密钥。',
    '站内计划为 ' +
      daily.zone +
      ' ' +
      times +
      '。按返回的计划建立或复用一个任务，告诉我下次时间和如何停止。没有调度能力不要称已开启。只读战报，不采集或写入成绩，不联系朋友。',
    '只发到期的 deliveries。用 card 显示状态、分差和操作。纯文字用 card.fallback 或 text。链接单独一行。缺数不判负，更正标版本。按站点、本人和 key 去重，确认私聊接收才 yipai_ack，撤权即停。',
  ].join('\n');
}
// A self-contained fictional example. Never substitute real player or race data.
const sampleTask = [
  '请只在这个私聊里生成一张交互演示卡，标题「一拍 · 晚风散步赛」，注明虚构示例。深蓝底，暖黄突出本人。大字写结论，最多三行正文。',
  '在同一张卡内切换「进度 / 待补记 / 更正」。三个独立示例都显示你已记录 28 分钟。',
  '进度示例：今日暂未结算。你排第 2，落后 14 分钟。再走 15 分钟，就能反超小北。',
  '待补记示例：等小北补记，胜负待定。缺记录不能当零。',
  '更正示例：已结算。你赢了，领先 5 分钟。更正替代旧结论。',
  '不能渲染交互卡时用文字。不要链接、排程、访问数据、申请配对或联系他人。',
].join('\n');
module.exports = { relay, task, localOnly, sampleTask, connectionTask };
