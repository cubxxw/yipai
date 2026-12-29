// All definitions are data. Published games and old rooms snapshot their own config.
import { nightTrain } from './story.mjs';

export const metrics = Object.freeze({
  steps: { name: '步数', unit: '步', example: '8640' },
  walk: { name: '步行时长', unit: '分钟', example: '35', max: 1440 },
  read: { name: '阅读时长', unit: '分钟', example: '25', max: 1440 },
  sport: { name: '运动时长', unit: '分钟', example: '40', max: 1440 },
});
const definitions = [
  [
    'clock',
    '停在 3 秒',
    '点开始，数到三再点停。',
    { seconds: 3, visible: 0.8 },
    '比一比',
  ],
  [
    'know',
    '谁更懂我',
    '我先选一张，朋友猜一次就揭晓。',
    { mode: 'guess', theme: -1, prompt: '', a: '', b: '' },
    '猜一猜',
  ],
  [
    'steps',
    '昨天谁走得多',
    '填同一天的步数，直接比多少。',
    { metric: 'steps' },
    '比一比',
  ],
  [
    'meet',
    '在哪碰面',
    '在同一片海边，你们会在哪里碰面？',
    { prompt: '你在哪儿等我？', range: 16 },
    '碰一碰',
  ],
  [
    'fire',
    '一笔烟花',
    '画一笔，点亮朋友的夜空。',
    { tone: '金橙', prompt: '按住夜空，画一朵烟花' },
    '碰一碰',
  ],
  [
    'seek',
    '摸黑寻星',
    '跟着金光，找到藏起来的星星。',
    { radius: 10, count: 3 },
    '比一比',
  ],
  ['story', '末班车', '广播里的朋友，值得相信吗？', nightTrain, '碰一碰'],
  [
    'number',
    '别撞号',
    '选最大的数，别和别人撞上。',
    { numbers: [1, 3, 5], rule: 'solo' },
    '比一比',
  ],
];
export const catalog = definitions.map(
  ([kind, title, desc, config, category], i) => ({
    id: kind,
    kind,
    title,
    desc,
    config,
    category,
    home: i < 5,
    official: true,
    author: '一拍官方',
    version: ['clock', 'know', 'meet', 'fire'].includes(kind) ? 2 : 1,
  }),
);
export const base = (id) => catalog.find((g) => g.id === id);
export const isGuess = (g) => g.kind === 'know' && g.config.mode === 'guess';
import { topics } from './topics.mjs';
export const topicCount = topics.length;
export function dayKey(at = new Date()) {
  const d = new Date(at);
  d.setDate(d.getDate() - 1);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function reading(g, a, ok) {
  const spec = metrics[g.config.metric];
  ok(
    Number.isSafeInteger(a?.value) &&
      a.value >= 0 &&
      a.value <= (spec.max ?? Number.MAX_SAFE_INTEGER),
    spec.max ? '请填写 0 到 1440 的整数' : '请填写非负整数',
  );
  return { value: a.value };
}
export function errorMs(g, a) {
  return Math.abs(a.ms - Math.round(g.config.seconds * 1000));
}
export function comparison(g, one, two) {
  const points = (a) =>
    g.kind === 'clock' ? -errorMs(g, a) : g.kind === 'seek' ? -a.ms : a.value;
  const delta = points(one) - points(two);
  return { win: Math.sign(delta), gap: Math.abs(delta) };
}
