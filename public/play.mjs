import { ending } from './shared/story.mjs';
import { app, $, ic, esc, b, img, toast } from './ui.mjs';
import { tones, rules, score, topic, bots } from './shared/rules.mjs';
import { place } from './shared/place.mjs';
import { sparks } from './sparks.mjs';
const bay = await fetch('/bay.json').then((r) => r.json());
const loc = (p) => bay.locations[place(p, bay)].name;
const second = (t) => (t / 1000).toFixed(3) + ' 秒';
let dispose = () => {};
export function stop() {
  dispose();
  dispose = () => {};
}
const limit = (v) => Math.min(1, Math.max(0, v));
function point(e, p) {
  const a = p.getBoundingClientRect();
  return [
    limit((e.clientX - a.x) / a.width),
    limit((e.clientY - a.y) / a.height),
  ];
}
const percent = ([x, y]) => 'left:' + x * 100 + '%;top:' + y * 100 + '%';
const artPick = (n, k) =>
  '<button class="choice" data-pick="' +
  n +
  '"><img alt="" src="' +
  img(k) +
  '"></button>';
const hero = (t) => '<h2>' + esc(t) + '</h2>';
const paw =
  '<svg viewBox="0 0 36 30" fill="currentColor"><ellipse cx="6" cy="12" rx="3.6" ry="5"/><ellipse cx="14" cy="6" rx="3.8" ry="5"/><ellipse cx="23" cy="6" rx="3.8" ry="5"/><ellipse cx="31" cy="12" rx="3.6" ry="5"/><path d="M18 12C13 12 6 21 8 26S16 27 18 27s9 4 11-1-6-14-11-14Z"/></svg>';
function frame(g, label, exit = 'exit', end = false) {
  $('#toast').hidden = true;
  stop();
  app.innerHTML =
    '<section class="player ' +
    g.kind +
    (end ? ' end' : '') +
    '"><div class="playbox"><header class="phead">' +
    b(exit, ic('left'), 'iconBtn', '返回') +
    '<div>' +
    (g.kind === 'number' && !end
      ? ''
      : '<strong>' + esc(g.title) + '</strong>') +
    '<small>' +
    esc(label) +
    '</small></div>' +
    b('instructions', ic('menu'), 'iconBtn', '玩法说明') +
    '</header><div id="playbody"></div></div></section>';
  return $('#playbody');
}
export function play(g, params, complete, { label = '单人试玩', exit } = {}) {
  const dom = frame(g, label, exit),
    c = g.config;
  let off = false,
    submitted = false,
    clean = () => {};
  dispose = () => {
    off = true;
    clean();
  };
  const finish = async (v) => {
    if (off || submitted) return;
    submitted = true;
    try {
      await complete(v);
    } catch (e) {
      if (!off) {
        submitted = false;
        toast(e.message);
        dom.insertAdjacentHTML(
          'beforeend',
          '<button class="retry primary">重试提交</button>',
        );
        dom.querySelector('.retry').onclick = (e) => {
          e.currentTarget.remove();
          finish(v);
        };
      }
    }
  };
  if (g.kind === 'story') {
    const steps = [];
    function scene(i) {
      const s = c.scenes[i];
      dom.innerHTML =
        '<div class="stage"><img src="' +
        img(s.art) +
        '" alt=""><div class="lines"><p>' +
        esc(s.text) +
        '</p>' +
        s.choices
          .map(
            (v, n) =>
              '<button data-choice="' +
              n +
              '">' +
              esc(v.label) +
              ic('right') +
              '</button>',
          )
          .join('') +
        '</div></div>';
      dom.querySelectorAll('[data-choice]').forEach(
        (el, n) =>
          (el.onclick = () => {
            steps.push(n);
            const j = s.choices[n].next;
            if (j < 0) finish({ steps });
            else scene(j);
          }),
      );
    }
    scene(0);
  } else if (g.kind === 'number') {
    dom.innerHTML =
      '<div class="burst"><h1>' +
      esc(g.title) +
      '</h1><img class="cats" alt="" src="art/kit.webp"><div class="strip">' +
      rules[c.rule] +
      '</div><div class="cards">' +
      c.numbers
        .map(
          (n) =>
            '<button class="card" aria-label="选 ' +
            n +
            '"><span>' +
            n +
            '</span>' +
            paw +
            '</button>',
        )
        .join('') +
      '</div><p>暗选一张，得分最高的人赢</p></div>';
    if (g.title.length > 5) dom.querySelector('h1').className = 'long';
    dom.querySelectorAll('.card span').forEach((el) => {
      if (el.innerText.length > 1) el.className = 'long';
    });
    dom.querySelectorAll('.card').forEach(
      (el, i) =>
        (el.onclick = () => {
          el.classList.add('picked');
          finish({ pick: c.numbers[i] });
        }),
    );
  } else if (g.kind === 'know') {
    const t = topic(g, params.q);
    function step(own) {
      dom.innerHTML =
        '<div class="ask"><p>' +
        (own == null
          ? '先选自己喜欢的'
          : '你选了「' + esc(t.labels[own]) + '」') +
        '</p>' +
        hero(own == null ? t.question : '那你猜，对方会选哪张？').replace(
          '，',
          '，<br>',
        ) +
        t.labels
          .map((v, i) =>
            artPick(i, params.q + '-' + i).replace(
              '</button>',
              '<b>' + esc(v) + '</b>' + ic('right') + '</button>',
            ),
          )
          .join('') +
        '</div>';
      dom
        .querySelectorAll('[data-pick]')
        .forEach(
          (el, i) =>
            (el.onclick = () =>
              own == null ? step(i) : finish({ own, guess: i })),
        );
    }
    step();
  } else if (g.kind === 'clock') {
    dom.innerHTML =
      '<button class="dial" aria-label="启动秒表"><p>停在 <b>' +
      c.seconds.toFixed(2) +
      '</b> 秒</p><div class="watch"><strong>0.00</strong><small>SECONDS</small></div><span>点一下开始</span><em>数字会在 ' +
      c.visible +
      ' 秒后隐去，再点一次停表</em></button>';
    let start = null,
      raf,
      button = dom.querySelector('.dial'),
      num = dom.querySelector('.watch strong');
    function update() {
      const dt = performance.now() - start;
      num.textContent = dt < c.visible * 1000 ? (dt / 1000).toFixed(2) : '···';
      if (dt < c.visible * 1000) raf = requestAnimationFrame(update);
    }
    button.onclick = () => {
      if (start == null) {
        start = performance.now();
        button.classList.add('ticking');
        button.querySelector('span').textContent = '凭直觉按停';
        button.setAttribute('aria-label', '按停');
        update();
      } else {
        cancelAnimationFrame(raf);
        const ms = Math.round(performance.now() - start);
        num.textContent = second(ms);
        button.disabled = true;
        finish({ ms });
      }
    };
    clean = () => cancelAnimationFrame(raf);
  } else if (g.kind === 'meet') {
    dom.innerHTML =
      '<button class="harbor"><h2>' +
      esc(c.prompt).replace('，', '，<br>') +
      '</h2>' +
      bay.locations
        .filter((s) => s.ring)
        .map((x) => '<i style="' + percent(x.at) + '"></i>')
        .join('') +
      '<span class="guide">轻点画面，选个地方</span></button>';
    let cursor = 0;
    const target = dom.querySelector('.harbor');
    target.onkeydown = (e) => {
      if (e.key.startsWith('Arrow')) {
        cursor =
          (cursor + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? 9 : 1)) % 10;
        toast('回车选' + bay.locations[cursor].name);
      }
    };
    target.onclick = (e) =>
      finish({ pin: e.detail ? point(e, target) : bay.locations[cursor].at });
  } else if (g.kind === 'seek') {
    dom.innerHTML =
      '<button class="night" aria-label="拖动寻找星星"><div class="shade"></div><div class="torch"><i>•••</i></div><div class="little">✦</div><h2>找到 ' +
      c.count +
      ' 颗星</h2><span class="guide">按住画面，跟着金光走</span></button>';
    const t = dom.querySelector('.night'),
      star = t.querySelector('.little');
    let i = 0,
      press = false,
      origin,
      here = [0.5, 0.6];
    const move = (p, active = true) => {
      if (i >= c.count) return;
      const [x, y] = (here = p),
        [u, v] = params.targets[i];
      const dx = (u - x) * t.clientWidth,
        dy = (v - y) * t.clientHeight,
        d = Math.hypot(dx, dy) / t.clientWidth;
      t.style.setProperty('--x', x * 100 + '%');
      t.style.setProperty('--y', y * 100 + '%');
      t.querySelector('.torch i').style.transform =
        'rotate(' + Math.atan2(dy, dx) + 'rad)';
      star.style = percent([u, v]) + ';opacity:' + limit(1.6 - d * 5);
      if (!active) return;
      if (!origin) origin = performance.now();
      if (d < c.radius / 100) {
        i++;
        if (i === c.count)
          return finish({
            ms: Math.max(1, Math.round(performance.now() - origin)),
          });
        t.querySelector('h2').textContent = '找到了 ' + i + ' / ' + c.count;
        t.querySelector('.guide').textContent = '继续追下一颗星！';
        move(p, false);
      } else
        t.querySelector('.guide').textContent =
          d < 0.23
            ? '快碰到了！'
            : '往' +
              (Math.abs(dx) > Math.abs(dy)
                ? dx > 0
                  ? '右'
                  : '左'
                : dy > 0
                  ? '下'
                  : '上') +
              '找';
    };
    move(here, false);
    t.onpointerdown = (e) => {
      t.setPointerCapture(e.pointerId);
      press = true;
      move(point(e, t));
    };
    t.onpointermove = (e) => {
      if (press) move(point(e, t));
    };
    t.onlostpointercapture = () => (press = false);
    t.onkeydown = (e) => {
      const [x, y] = here,
        delta = {
          ArrowRight: [0.045, 0],
          ArrowLeft: [-0.045, 0],
          ArrowUp: [0, -0.023],
          ArrowDown: [0, 0.023],
        }[e.key];
      if (delta) {
        e.preventDefault();
        move([limit(x + delta[0]), limit(y + delta[1])]);
      }
    };
  } else if (g.kind === 'fire') {
    dom.innerHTML =
      '<div class="lightbox"><h2>' +
      esc(c.prompt) +
      '</h2><canvas aria-label="画布" tabindex="0"></canvas><span class="guide">在夜空画一笔，松手绽放</span></div>';
    const cv = dom.querySelector('canvas'),
      fx = sparks(cv, tones[c.tone]);
    let path = [];
    cv.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      cv.setPointerCapture(e.pointerId);
      path = [point(e, cv)];
      fx.clear();
    };
    cv.onpointermove = (e) => {
      if (cv.hasPointerCapture(e.pointerId)) {
        path.push(point(e, cv));
        fx.draw(path);
      }
    };
    cv.onpointerup = (e) => {
      if (cv.hasPointerCapture(e.pointerId)) {
        const out =
          path.length <= 160
            ? path
            : Array.from(
                { length: 160 },
                (_, i) => path[Math.round(((path.length - 1) * i) / 159)],
              );
        finish({ path: out });
      }
    };
    cv.onkeydown = (e) => {
      if (e.key === 'Enter')
        finish({
          path: [
            [0.5, 0.22],
            [0.25, 0.55],
            [0.7, 0.42],
            [0.32, 0.24],
            [0.5, 0.6],
            [0.5, 0.22],
          ],
        });
    };
    clean = fx.clear;
  }
}
function pins(me, other, name, close) {
  const position = ([x, y]) => [
    Math.max(0.145, Math.min(0.855, x)),
    Math.max(0.359, Math.min(0.68, y - 0.06)),
  ];
  const a = position(me),
    d = position(other);
  if (!close && Math.hypot(a[0] - d[0], (a[1] - d[1]) * 2) < 0.32) {
    a[1] = Math.max(0.36, a[1] - 0.065);
    d[1] = a[1] + 0.12;
  }
  const tags = close
    ? '<b style="' + percent(a) + '">碰面了 ✦</b>'
    : '<b style="' +
      percent(a) +
      '">你</b><b style="' +
      percent(d) +
      '">' +
      esc(name) +
      '</b>';
  const [x, y] = me.map((x) => x * 100),
    [u, v] = other.map((x) => x * 100);
  return (
    '<div class="pins"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M' +
    x +
    ' ' +
    y +
    ' Q' +
    (x + u) / 2 +
    ' ' +
    Math.max(0, Math.min(y, v) - Math.min(14, Math.hypot(x - u, y - v) * 0.3)) +
    ' ' +
    u +
    ' ' +
    v +
    '" stroke="#ffde7b" stroke-width=".6" stroke-dasharray=".3 1.3" stroke-linecap="round" fill="none"/></svg><i style="' +
    percent(me) +
    '"></i><i style="' +
    percent(other) +
    '"></i>' +
    tags +
    '</div>'
  );
}
export function previewRound(g, params, me, a) {
  return {
    game: g,
    state: 'preview',
    players: [{ ...me, answer: a }, ...bots(g)],
    params,
  };
}
export function result(room, uid, controls) {
  const { game: g, params, players } = room,
    c = g.config;
  const shared = room.state === 'pass';
  if (shared) uid = players[0].id;
  const mine = players.find((x) => x.id === uid),
    me = mine.answer,
    other = players.find((x) => x.id !== uid),
    them = other?.answer;
  const demo = room.state !== 'done',
    nick = (p) => (p.id === uid && !shared ? '你' : esc(p.name));
  const label = shared
    ? '同屏揭晓' + (g.kind === 'number' ? ' · 一位电脑' : '')
    : demo
      ? room.state === 'preview'
        ? '创作预览'
        : other?.bot
          ? '练习局 · 电脑对手'
          : '个人成绩'
      : '好友局 · 已揭晓';
  const d = frame(
    g,
    label,
    room.state === 'preview' ? 'previewBack' : 'exit',
    true,
  );
  let h = '',
    text = '',
    detail = '',
    after = () => {};
  if (g.kind === 'story') {
    const indices = players.map((p) => ending(c, p.answer.steps));
    const outcome = c.payoffs[indices[0] * c.endings.length + indices[1]];
    h = outcome.title;
    text = esc(outcome.text);
    detail =
      '<div class="pairing">' +
      players
        .map(
          (p, i) =>
            '<div><span>' +
            nick(p) +
            '</span><b>' +
            esc(c.endings[indices[i]]) +
            '</b>' +
            (outcome.a || outcome.b
              ? '<em>' + (i ? outcome.b : outcome.a) + ' 分</em>'
              : '') +
            '</div>',
        )
        .join('') +
      '</div>';
    d.style.backgroundImage = 'url(' + img(c.scenes[0].art) + ')';
  } else if (g.kind === 'number') {
    const s = score(
        c.rule,
        players.map((p) => p.answer.pick),
      ),
      v = Math.max(...s);
    const wins = players.filter((p, i) => s[i] === v);
    h = !v
      ? '这局都没得分！'
      : wins.length > 1
        ? '并列第一！'
        : wins[0].id === uid
          ? '你赢了！'
          : '这次差一点';
    text = rules[c.rule];
    detail =
      '<div class="ranks">' +
      players
        .map(
          (p, i) =>
            '<div class="' +
            (s[i] === v && v ? 'gold' : '') +
            '"><span>' +
            nick(p) +
            '</span><b>' +
            p.answer.pick +
            '</b><small>' +
            s[i] +
            ' 分</small></div>',
        )
        .join('') +
      '</div>';
  } else if (g.kind === 'know') {
    const q = topic(g, params.q),
      u = me.guess === them.own,
      v = them.guess === me.own;
    h =
      u && v
        ? '你俩都猜中了！'
        : !u && !v
          ? '居然都猜反了！'
          : u
            ? '还是你懂对方！'
            : '被看穿了！';
    text = q.line
      ? q.line[me.own + them.own]
      : me.own === them.own
        ? '你们选了同一张。'
        : '你们各选了一张。';
    detail =
      '<div class="two">' +
      [mine, other]
        .map(
          (p) =>
            '<div><img src="' +
            img(params.q + '-' + p.answer.own) +
            '"><span>' +
            nick(p) +
            ' · ' +
            esc(q.labels[p.answer.own]) +
            '</span></div>',
        )
        .join('') +
      '</div>';
  } else if (g.kind === 'clock' || g.kind === 'seek') {
    const clock = g.kind === 'clock',
      delta = (a) => (clock ? Math.abs(a.ms - c.seconds * 1000) : a.ms);
    const n = delta(me);
    h = other
      ? n === delta(them)
        ? '平手！'
        : n < delta(them)
          ? '你赢了！'
          : '就差一点！'
      : clock
        ? n < 50
          ? '神级手感！'
          : n < 250
            ? '差一点就中了！'
            : '再试一次？'
        : '星星找齐了！';
    text = clock
      ? '目标 ' + c.seconds + ' 秒，你差了 ' + second(n)
      : '你点亮了 ' + c.count + ' 颗星';
    detail =
      '<div class="times">' +
      players
        .map(
          (p) =>
            '<div>' +
            nick(p) +
            '<strong>' +
            second(p.answer.ms) +
            '</strong></div>',
        )
        .join('') +
      '</div>';
  } else if (g.kind === 'meet') {
    const ds = Math.hypot(
      me.pin[0] - them.pin[0],
      (me.pin[1] - them.pin[1]) * 1.9,
    );
    const a = place(me.pin, bay),
      z = place(them.pin, bay),
      close = ds <= c.range / 100;
    h = close
      ? '在这里碰面了！'
      : a === z
        ? bay.locations[a].same
        : '隔着一片风景。';
    text =
      '你在' +
      loc(me.pin) +
      '，' +
      nick(other) +
      '在' +
      loc(them.pin) +
      '。' +
      (close ? '这也太巧了。' : '');
    detail = pins(me.pin, them.pin, other.name, close);
  } else {
    h = other ? '两朵烟花相遇了。' : '这朵烟花是你的。';
    text = other ? '两个人画的，一起点亮。' : '发给朋友，让另一朵在旁边绽放。';
    detail = '<canvas id="showfire" aria-label="轻点重放"></canvas>';
    after = () => {
      const cv = $('#showfire'),
        fx = sparks(cv, tones[c.tone]);
      const show = () => {
        fx.clear();
        fx.now(me.path, 0, 0, !!them);
        if (them) fx.now(them.path, 1, 480, true);
      };
      cv.onclick = show;
      show();
      dispose = fx.clear;
    };
  }
  if (shared) {
    if (g.kind === 'number' && h === '这次差一点') h = '本局揭晓';
    if (g.kind === 'clock' || g.kind === 'seek')
      h = h === '平手！' ? h : h === '你赢了！' ? '先手赢了！' : '后手赢了！';
    if (g.kind !== 'story') {
      h = h
        .replace('你赢了', '先手赢了')
        .replace('还是你懂对方', '先手猜中了')
        .replace('被看穿了', '后手猜中了');
      text = text.replace('你在', '先手在').replace('你差了', '先手差了');
    }
    detail = detail.replace('>你</b>', '>先手</b>');
  }
  d.innerHTML =
    '<div class="receipt"><div class="reason">' +
    hero(h) +
    '<p>' +
    text +
    '</p></div>' +
    detail +
    '<div class="actions">' +
    controls +
    '</div></div>';
  after();
}
