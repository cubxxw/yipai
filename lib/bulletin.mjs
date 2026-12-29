// A card describes a particular dispatch revision, not today's mutable board.
// Keep the plain text useful for clients that don't render interactive cards.
import { chase, reportLine, units } from '../public/shared/competition.mjs';

export function bulletin(spec, result, uid, kind, finalText) {
  const mine = result?.board.find((p) => p.id === uid);
  const final = Boolean(finalText);
  const pending = !final && result.missing.length > 0;
  const live = kind !== 'result';
  const status = final ? 'weekly' : pending ? 'missing' : result.status;
  const hint =
    !pending && live && (!spec.mode || spec.mode === 'wins')
      ? chase(spec, result, uid)
      : '';
  const [headline, detail] = final
    ? finalText.split('\n')
    : [
        reportLine(spec, result, uid),
        mine?.value == null
          ? '你的成绩还没同步'
          : '你已记录 ' + units(spec, mine.value),
      ];
  return {
    status,
    label: final
      ? '本周结果'
      : pending
        ? '等待补记'
        : live
          ? kind === 'change'
            ? '排名变化 · 暂未结算'
            : '今日进度 · 暂未结算'
          : status === 'draw'
            ? '平局'
            : '已结算',
    headline,
    detail,
    hint,
    action:
      !final && mine?.value == null ? '补记成绩' : final ? '看周报' : '看排名',
  };
}

export function cardFor(d) {
  if (!d.card) return null; // Old reports stay as the original plain text.
  const snap = JSON.parse(d.card);
  const corrected = d.kind === 'result' && d.version > 1;
  const label = (corrected ? '更正 · ' : '') + snap.label;
  return {
    ...snap,
    label,
    day: d.day,
    path: '/#/race/' + encodeURIComponent(d.contest),
    fallback: [d.day + ' · ' + label, snap.headline, snap.detail, snap.hint]
      .filter(Boolean)
      .join('\n'),
  };
}
