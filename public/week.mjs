import { b, link, esc, ic, avatar } from './ui.mjs';
import { chase, reportLine } from './shared/competition.mjs';
export const modeLabel = (mode) =>
  ({
    wins: '7 天 · 比胜场',
    total: '7 天 · 比总量',
    together: '7 天 · 一起走',
  })[mode] || '每日赛';
export const rule = (spec) =>
  spec.mode === 'together'
    ? '每天大家都散步，算一起完成一天。'
    : spec.mode === 'total'
      ? '比 7 天累计' +
        esc(spec.label || spec.unit) +
        '，' +
        (spec.direction === 'low' ? '少' : '多') +
        '的赢。'
      : '每天' +
        esc(spec.label || spec.unit) +
        (spec.direction === 'low' ? '少' : '多') +
        '的人赢一天，7 天看胜场。';
export function delegation(state, checked = false) {
  if (!state.agent)
    return state.canPair
      ? '<details class="previousWeeks inlineConnect"><summary>让个人 Agent 自动记分（可选）</summary><p>把请求交给自己的 Agent，只输入它给你的码。确认后可代记本场成绩、看榜和安排战报，也能创作游戏、处理委托的猜题。</p>' +
          b('setup-agent', '复制接入请求', 'soft full') +
          '<input id="inlineCode"  autocomplete="off" placeholder="输入 10 位连接码" aria-label="一次性连接码" maxlength="15"></details>'
      : '<p class="inputHint">本场可手动报分。</p>';
  return (
    '<label class="delegate"><input type="checkbox" id="withAgent" value="' +
    esc(state.agent.id) +
    '" ' +
    (checked ? 'checked' : '') +
    '><span>交给 ' +
    esc(state.agent.name) +
    ' 跟赛<small>仅本场，可代记我的成绩、看榜和安排战报。需要它能读取数据并定期运行。</small></span></label>'
  );
}
export function weekBar(r, me) {
  const { week: w, history, today } = r;
  const days = [...history, today];
  if (!w.start) return '';
  return (
    '<section class="weekBar"><header><b>' +
    (w.mode === 'wins'
      ? '胜场'
      : w.mode === 'total'
        ? '已结算总量'
        : '共同进度') +
    '</b><strong>' +
    esc(
      !w.completed && w.state === 'playing'
        ? w.start === today.day
          ? '今晚首次结算'
          : '等完整成绩'
        : w.brief,
    ) +
    '</strong></header><div class="weekDays">' +
    w.dates
      .map((day, i) => {
        const d = days.find((x) => x.day === day);
        const done = d && ['draw', 'settled'].includes(d.status);
        const winner = done && d.board[0];
        const tie = done && d.status === 'draw';
        const mine = winner && winner.id === me.id;
        const text = !d
          ? '—'
          : d.status === 'pending'
            ? w.state === 'final'
              ? '缺报'
              : '待补'
            : !done
              ? '今天'
              : w.mode === 'together'
                ? d.board.every((p) => p.value > 0)
                  ? '完成'
                  : '未齐'
                : w.mode === 'total'
                  ? '已计'
                  : tie
                    ? '平局'
                    : mine
                      ? '你'
                      : winner.name;
        const cls = !done
          ? ''
          : w.mode !== 'wins' || tie
            ? 'neutral'
            : mine
              ? 'won'
              : 'lost';
        const label =
          '<small>' +
          Number(day.slice(5, 7)) +
          '/' +
          Number(day.slice(-2)) +
          '</small><span>' +
          esc(text) +
          '</span>';
        return d
          ? b(
              'race-day:' + day,
              label,
              'weekDay ' + cls + (d === today ? ' current' : ''),
              day + ' ' + text,
            )
          : '<span class="weekDay later">' + label + '</span>';
      })
      .join('') +
    '</div></section>'
  );
}
export function headline(r, me) {
  const { spec, today, week: w } = r;
  if (!w) return reportLine(spec, today, me.id);
  if (w.state === 'stopped') return '比赛已结束';
  if (w.state === 'final') return w.headline;
  if (w.state === 'closing') return '最后核对成绩';
  if (w.state === 'waiting') return '还差一位朋友开赛';
  if (!today.board.some((p) => p.value !== null))
    return r.tracking
      ? '等第一份成绩'
      : '今天' +
          (spec.kind === 'walk'
            ? '散步多久了？'
            : spec.kind === 'run'
              ? '跑了多远？'
              : spec.kind === 'read'
                ? '读了多久？'
                : spec.kind === 'steps'
                  ? '走了多少步？'
                  : '的成绩是多少？');
  if (w.mode === 'together') {
    const n = today.board.filter((p) => p.value > 0).length;
    return n === today.board.length
      ? '今天全员都走了！'
      : '等 ' + (today.board.length - n) + ' 人一起完成';
  }
  if (today.missing.length) return '等大家的成绩到齐';
  if (w.mode === 'total') return '今天 · ' + reportLine(spec, today, me.id);
  return (
    (today.board.length === 2 && chase(spec, today, me.id)) ||
    reportLine(spec, today, me.id)
  );
}
export function context(r, me) {
  const { today, spec, history, week: w } = r;
  if (w.state === 'final') {
    if (
      w.mode === 'wins' &&
      today.status === 'settled' &&
      today.board.length === 2 &&
      w.winner === today.leaders[0] &&
      r.standings[0].value - r.standings[1].value === 1
    ) {
      return (
        '最后一天，' +
        (w.winner === me.id ? '你' : today.board[0].name) +
        (spec.direction === 'low' ? '只少了 ' : '只多了 ') +
        today.gap +
        ' ' +
        spec.unit +
        '。'
      );
    }
    return (
      w.completed +
      ' 天计分' +
      (w.completed < 7 ? '，缺报日不计分。' : '，本周已结算。')
    );
  }
  if (w.state === 'closing') return '今天 08:00 公布周赛结果，之前可以补记。';
  if (w.mode === 'together') return '大家每天都出门散步，就算一起完成一天。';
  if (w.mode === 'total') return '只累计全员报齐的日期，今天的成绩零点后计入。';
  const last = history[0];
  const y =
    last && last.status === 'settled'
      ? last.board.length === 2
        ? '昨天你' +
          (last.leaders.includes(me.id) ? '赢' : '输') +
          '了 ' +
          last.gap +
          ' ' +
          spec.unit +
          '。'
        : '昨天' + reportLine(spec, last, me.id) + '。'
      : '';
  if (
    today.board.length === 2 &&
    w.dates[6] === today.day &&
    r.standings[0].value === r.standings[1].value &&
    !history.some((x) => x.status === 'pending')
  )
    return y + '今天谁赢，谁就拿下这周。';
  return (
    y +
    ((today.board.length > 2 && chase(spec, today, me.id)) ||
      '每天零点结算，赢的天数多的人获胜。')
  );
}
export function renewal(r, state) {
  const w = r.week;
  if (w.next)
    return link(
      'race/' + w.next,
      '新一周已经开赛，去看看 ' + ic('right'),
      'primary full',
    );
  if (!w.canRenew) return '';
  const scope =
    r.tracking && state.agent
      ? '，继续由 ' + esc(state.agent.name) + ' 跟赛'
      : '';
  return (
    '<div class="renewal">' +
    (w.optedIn
      ? '<b>已记下你的选择</b><p>所有人都愿意才开赛。决定不会单独告诉别人。</p>' +
        b('race-undo', '撤回选择', 'minor')
      : '<p>沿用本场规则' +
        scope +
        '。今天全员同意才开赛，选择保密。</p>' +
        b('race-renew', '再比一周', 'primary full')) +
    '</div>'
  );
}
export function archiveList(state, uid) {
  const rows = state.arena.archive.filter(
    (r) => !uid || r.standings.some((p) => p.id === uid),
  );
  if (!rows.length) return '';
  return (
    '<details class="previousWeeks"><summary>交手记录 · ' +
    rows.length +
    ' 场</summary>' +
    rows
      .map((r) =>
        link(
          'race/' + r.id,
          '<small>' +
            esc(r.spec.title) +
            ' · ' +
            r.week.last +
            '</small><b>' +
            esc(r.week.headline) +
            '　' +
            esc(r.week.brief) +
            '</b>',
          'reportItem',
        ),
      )
      .join('') +
    '</details>'
  );
}
export function messages(r, me) {
  if (!r.messages.length) return '';
  return (
    '<div class="weekMessages">' +
    r.messages
      .slice(-1)
      .map(
        (m) =>
          avatar(m.from) +
          '<span><strong>' +
          esc(m.from.id === me.id ? '你' : m.from.name) +
          '</strong>　' +
          esc(m.body) +
          '</span>',
      )
      .join('') +
    (r.messages.length > 1 ? b('race-thread', '全部', 'minor') : '') +
    '</div>'
  );
}
