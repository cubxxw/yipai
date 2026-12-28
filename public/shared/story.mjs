export const nightTrain = {
  scenes: [
    {
      text: '末班车上只有你一个人。广播里突然传来朋友的声音。\n「快下车，我在站台等你。」',
      art: '2-0',
      choices: [
        { label: '下车找朋友', next: -1 },
        { label: '留在车上', next: -2 },
      ],
    },
  ],
  endings: ['下车', '留车'],
  payoffs: [
    {
      title: '站台重逢',
      text: '你俩一起下了车。广播室的门开着，里面坐着十年后的你们。',
      a: 2,
      b: 2,
    },
    {
      title: '隔窗换位',
      text: '车门一关，留在车上的人站在了月台。下车的人还在车里。',
      a: 1,
      b: 2,
    },
    {
      title: '广播接力',
      text: '一个人下了车。另一个人这才看清，手里握着广播的话筒。',
      a: 2,
      b: 1,
    },
    {
      title: '终点同行',
      text: '谁都没下车。旁边的空座位上，慢慢显出了对方的身影。',
      a: 1,
      b: 1,
    },
  ],
};
const art = /^([0-5]-[01]|meet|clock|fire|number|seek|know)$/;
export function story(c, ok, line) {
  const arr = (a, min = 1) => {
    ok(Array.isArray(a) && a.length >= min, '需要完整的场景和结局');
    return a;
  };
  const endings = arr(c.endings, 2).map((v) => line(v, 16));
  const seen = new Set([0]);
  const scenes = arr(c.scenes).map(({ art: key, text, choices }, i) => {
    ok(
      seen.has(i) && art.test(key) && typeof key === 'string',
      '请检查场景配图与连接',
    );
    ok(arr(choices, 2).length <= 4, '每幕可以有 2 到 4 个动作');
    return {
      text: line(text, 90),
      art: key,
      choices: choices.map(({ label, next }) => {
        ok(
          Number.isInteger(next) &&
            ((next > i && next < c.scenes.length) ||
              (next < 0 && -next <= endings.length)),
          '场景需要指向下一幕或结局',
        );
        seen.add(next);
        return { label: line(label, 18), next };
      }),
    };
  });
  ok(
    endings.every((_, i) => seen.has(-i - 1)) &&
      arr(c.payoffs).length === endings.length ** 2,
    '还缺双人结局',
  );
  const payoffs = c.payoffs.map(({ title, text, a, b }) => {
    ok(Number.isSafeInteger(a) && Number.isSafeInteger(b), '请检查结局得分');
    return { title: line(title, 20), text: line(text, 80), a, b };
  });
  return { scenes, endings, payoffs };
}
export function ending(c, steps) {
  let at = 0;
  if (!Array.isArray(steps)) return -1;
  for (const n of steps) {
    if (!Number.isInteger(n) || at < 0 || !c.scenes[at]?.choices[n]) return -1;
    at = c.scenes[at].choices[n].next;
  }
  return -at - 1;
}
export function autoPlay(c) {
  let i = 0,
    steps = [];
  while (i >= 0) {
    const opts = c.scenes[i].choices,
      n = Math.floor(Math.random() * opts.length);
    steps.push(n);
    i = opts[n].next;
  }
  return { steps };
}
