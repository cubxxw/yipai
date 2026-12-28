import { metrics, comparison } from '../shared/registry.mjs';
import { esc } from '../ui.mjs';
const fmt = (x) => x.toLocaleString('zh-CN');
export function renderSteps(root, g, params, finish, opponent, previous) {
  const { unit, name, max, example } = metrics[g.config.metric];
  const prompt = opponent ? '与' + esc(opponent) + '比' + name : '你的' + name;
  root.innerHTML =
    '<form class="measure"><div class="vista"></div><div class="measureBody"><small>' +
    esc(params.day) +
    ' · 手动填写</small><h2>' +
    prompt +
    '</h2><label><input autocomplete="off" required inputmode="numeric" pattern="[0-9]+" aria-label="' +
    name +
    '" placeholder="' +
    example +
    '" value="' +
    (previous ?? '') +
    '"><b>' +
    unit +
    '</b></label><p>' +
    (previous != null ? '已填入你当天的上次记录，可修改。' : '') +
    (opponent
      ? '提交后，双方都能看见这一天的数值。'
      : '先存给自己，邀请后对方交卷才能看到。') +
    '</p><button class="primary full">' +
    (opponent ? '提交并揭晓' : '记下成绩') +
    '</button></div></form>';
  const field = root.querySelector('input');
  field.oninput = () => field.setCustomValidity('');
  root.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    const value = Number(field.value);
    if (
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > (max ?? Number.MAX_SAFE_INTEGER)
    ) {
      field.setCustomValidity(
        max ? '请填写 0 到 1440 的整数' : '请输入有效的步数',
      );
      field.reportValidity();
      return;
    }
    finish({ value });
  };
}
export function stepsResult(g, players, nick, shared, day) {
  const [a, b] = players,
    { unit, name } = metrics[g.config.metric];
  const { win, gap } = b
    ? comparison(g, a.answer, b.answer)
    : { win: 0, gap: a.answer.value };
  const title = !b
    ? '<b>' + fmt(gap) + '</b> ' + unit
    : !win
      ? '平手！'
      : (shared ? '先手' : '你') +
        (win > 0 ? '赢了 ' : '输了 ') +
        '<b>' +
        fmt(gap) +
        '</b> ' +
        unit;
  const high = Math.max(...players.map((x) => x.answer.value), 1);
  return {
    title,
    note: esc(day) + ' · ' + name + ' · 手填',
    detail:
      '<div class="bars">' +
      players
        .map(
          (p) =>
            '<div><span>' +
            nick(p) +
            '</span><strong>' +
            fmt(p.answer.value) +
            ' ' +
            unit +
            '</strong></div><i style="--filled:' +
            (p.answer.value / high) * 100 +
            '%"></i>',
        )
        .join('') +
      '</div>',
  };
}
