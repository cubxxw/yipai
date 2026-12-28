import { nightTrain, story, ending, autoPlay } from './story.mjs';
import { topics } from './topics.mjs';
export const catalog = [
  [
    'number',
    '别撞号',
    '选最大的数，别和别人撞上。',
    { numbers: [1, 3, 5], rule: 'solo' },
  ],
  [
    'know',
    '就知道',
    '先选自己喜欢的，再猜朋友的。',
    { theme: -1, prompt: '', a: '', b: '' },
  ],
  ['clock', '差一秒', '数字消失后，凭直觉按停。', { seconds: 3, visible: 0.8 }],
  [
    'fire',
    '一笔烟花',
    '画一笔，点亮朋友的夜空。',
    { tone: '金橙', prompt: '画一朵烟花，送给谁？' },
  ],
  [
    'meet',
    '今晚见面',
    '在同一片海边，你们会在哪里碰面？',
    { prompt: '今晚见面，你在哪儿等我？', range: 16 },
  ],
  ['story', '末班车', '广播里的朋友，值得相信吗？', nightTrain],
  [
    'seek',
    '摸黑寻星',
    '跟着金光，找到藏起来的星星。',
    { radius: 10, count: 3 },
  ],
].map(([kind, title, desc, config]) => ({
  id: kind,
  kind,
  title,
  desc,
  config,
  official: true,
  author: '一拍官方',
  version: 1,
}));
export const base = (id) => catalog.find((x) => x.kind === id);
export const rules = {
  solo: '只有独选才得分',
  team: '两人撞号也得分',
  split: '两人撞号平分',
  twins: '只有两人撞号才得分',
};
export const tones = {
  金橙: ['#FFD171', '#ff9b5a', '#ff82b1', '#ffefca'],
  冰蓝: ['#87edff', '#9bb1ff', '#fff2f5', '#4e99ff'],
  樱粉: ['#ff81ab', '#ffb3d7', '#fdab74', '#ffe8f7'],
  极光: ['#93ffde', '#78dafe', '#cca0ff', '#81fe90'],
};
export function requireOK(ok, why = '这个操作无法完成', status = 400) {
  if (!ok) throw Object.assign(Error(why), { status });
}
export function line(x, n = 24, min = 1) {
  requireOK(
    typeof x === 'string' &&
      x.trim().length >= min &&
      [...x.trim()].length <= n,
    '请填写' + min + ' 到 ' + n + ' 个字',
  );
  return x.trim().replace(/[\r\n\t]+/g, ' ');
}
export function validate(raw) {
  const { kind, title, desc, config: c } = raw || {};
  requireOK(base(kind) && c, '请先选择基础玩法');
  const num = (v, l, h, whole = true) => {
    requireOK(
      Number.isFinite(v) && v >= l && v <= h && (!whole || Number.isInteger(v)),
      '数值范围应为 ' + l + ' 到 ' + h,
    );
    return v;
  };
  const param = (val, obj) => {
    requireOK(Object.hasOwn(obj, val), '请从已有选项里选择');
    return val;
  };
  let config = {};
  if (kind === 'story') config = story(c, requireOK, line);
  else if (kind === 'number') {
    requireOK(
      Array.isArray(c.numbers) &&
        c.numbers.length === 3 &&
        new Set(c.numbers).size === 3,
      '请给出三个不同的数字',
    );
    config = {
      numbers: c.numbers.map((n) => num(n, 1, 99)),
      rule: param(c.rule, rules),
    };
  } else if (kind === 'know') {
    config = {
      theme: num(c.theme, -1, 5),
      prompt: line(c.prompt || '', 32, 0),
      a: line(c.a || '', 8, 0),
      b: line(c.b || '', 8, 0),
    };
    requireOK(
      (!config.a && !config.b) ||
        (config.a && config.b && config.a !== config.b),
      '请写两个不同的选项',
    );
    requireOK(
      config.theme !== -1 || (!config.a && !config.b && !config.prompt),
      '要写自己的问题，请先选择配图。',
    );
  } else if (kind === 'meet')
    config = { prompt: line(c.prompt, 28), range: num(c.range, 5, 45) };
  else if (kind === 'fire')
    config = { prompt: line(c.prompt, 28), tone: param(c.tone, tones) };
  else if (kind === 'clock')
    config = {
      seconds: num(c.seconds, 1, 15, false),
      visible: num(c.visible, 0.1, Math.min(5, c.seconds * 0.9), false),
    };
  else if (kind === 'seek')
    config = { radius: num(c.radius, 5, 20), count: num(c.count, 1, 7) };
  return { kind, title: line(title, 16), desc: line(desc, 38), config };
}
const point = (a) =>
  Array.isArray(a) &&
  a.length === 2 &&
  a.every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
export function answer(g, a) {
  const k = g.kind;
  if (k === 'story') {
    requireOK(ending(g.config, a?.steps) >= 0, '请走到结局');
    return { steps: a.steps };
  }
  if (k === 'number') {
    requireOK(g.config.numbers.includes(a?.pick), '选一张牌');
    return { pick: a.pick };
  }
  if (k === 'know') {
    requireOK(
      [0, 1].includes(a?.own) && [0, 1].includes(a?.guess),
      '需要两份选择',
    );
    return { own: a.own, guess: a.guess };
  }
  if (k === 'meet') {
    requireOK(point(a?.pin), '选个位置');
    return { pin: a.pin };
  }
  if (k === 'fire') {
    requireOK(
      Array.isArray(a?.path) &&
        a.path.length >= 1 &&
        a.path.length <= 180 &&
        a.path.every(point),
      '请画一笔',
    );
    return { path: a.path };
  }
  requireOK(
    Number.isSafeInteger(a?.ms) && a.ms >= 0 && a.ms <= 86400000,
    '无效计时',
  );
  return { ms: a.ms };
}
export function topic(g, q) {
  const def = topics[q],
    c = g.config;
  return {
    labels: c.a ? [c.a, c.b] : def.opts,
    question: c.prompt || def.ask.join(''),
    line: c.prompt || c.a ? null : def.line,
  };
}
export function randomRound(g) {
  const rand = () => Math.random();
  return {
    q:
      g.kind === 'know' && g.config.theme !== -1
        ? g.config.theme
        : Math.floor(rand() * 6),
    targets:
      g.kind === 'seek'
        ? Array.from({ length: g.config.count }, () => [
            0.13 + 0.74 * rand(),
            0.27 + 0.5 * rand(),
          ])
        : [],
  };
}
export function bots(g) {
  const choice = (x) => x[Math.floor(Math.random() * x.length)];
  const bot = (n, a) => ({
    bot: true,
    name: '电脑 ' + n,
    id: 'cpu' + n,
    answer: a,
  });
  if (g.kind === 'story') return [bot(1, autoPlay(g.config))];
  if (g.kind === 'number')
    return [1, 2].map((n) => bot(n, { pick: choice(g.config.numbers) }));
  if (g.kind === 'know')
    return [bot(1, { own: choice([0, 1]), guess: choice([0, 1]) })];
  if (g.kind === 'meet')
    return [
      bot(1, {
        pin: choice([
          [0.823, 0.38],
          [0.82, 0.67],
          [0.215, 0.64],
          [0.15, 0.437],
          [0.628, 0.56],
        ]),
      }),
    ];
  return [];
}
export function score(rule, picks) {
  return picks.map((n) => {
    const m = picks.filter((v) => v === n).length;
    if (m >= 3) return 0;
    if (m === 1) return rule === 'twins' ? 0 : n;
    return rule === 'solo' ? 0 : rule === 'split' ? n / 2 : n;
  });
}
