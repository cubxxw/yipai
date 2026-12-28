// Only these fields travel to the other player before they answer.
// In particular never spread a saved round, a prediction, or a player's input.
import { bots, requireOK as ok } from './rules.mjs';
import { dayKey, topicCount } from './registry.mjs';

export function publicParams(meta) {
  const { q, targets, day } = meta;
  return { q, targets, ...(day ? { day } : {}) };
}
export function prepare(g, p, today = dayKey()) {
  const q = p?.q;
  ok(Number.isInteger(q) && q >= 0 && q < topicCount, '题目已失效');
  if (g.kind === 'know' && g.config.theme !== -1) ok(q === g.config.theme);
  const targets = g.kind === 'seek' ? p.targets : [];
  ok(
    Array.isArray(targets) &&
      targets.length === (g.config.count || 0) &&
      targets.every(
        (pt) =>
          Array.isArray(pt) &&
          pt.length === 2 &&
          pt.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
      ),
    '请重新开局',
  );
  if (g.kind === 'steps') ok(p.day === today, '日期已变化，请重新打开这局');
  return {
    q,
    targets,
    cpu: bots(g),
    ...(g.kind === 'steps' ? { day: today } : {}),
  };
}
