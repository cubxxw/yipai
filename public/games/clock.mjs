import { esc } from '../ui.mjs';
import { comparison, errorMs } from '../shared/registry.mjs';

const sec = (ms) => (ms / 1000).toFixed(3);
export const elapsed = (ms) => (ms >= 1000 ? sec(ms) + ' 秒' : ms + ' 毫秒');
const digits = (value) => '<b>' + esc(value) + '</b>';
const ticks = Array.from(
  { length: 60 },
  (_, i) => '<i style="--angle:' + i * 6 + 'deg"></i>',
).join('');

export function renderDial(root, game, finish, benchmark) {
  const target = game.config.seconds;
  const phrase = target === 3 ? '数到三' : '到 ' + target + ' 秒';
  const hint = '按住表盘，' + phrase + '松手';
  root.innerHTML =
    '<div class="attempt"><div class="brief"><h1>停在 ' +
    digits(target) +
    ' 秒</h1><p>' +
    hint +
    '</p>' +
    (benchmark == null
      ? ''
      : '<p class="benchmark">对手停在 ' + sec(benchmark) + ' 秒</p>') +
    '</div>' +
    '<button type="button" class="timepad" aria-label="' +
    esc(hint) +
    '" aria-keyshortcuts="Space Enter"><span class="rim" aria-hidden="true">' +
    ticks +
    '<svg viewBox="0 0 24 24"><path d="m12 0 3.45 7.96 8.55.76-6.5 5.72L19.4 23 12 18.5 4.6 23l1.9-8.56L0 8.72l8.55-.76Z"/></svg></span><strong>0.000</strong><span class="grip">按住</span></button></div>';
  const button = root.querySelector('.timepad'),
    display = button.querySelector('strong'),
    grip = button.querySelector('.grip');
  let held = null,
    start = 0,
    raf = 0;
  const update = () => {
    const dt = performance.now() - start;
    if (dt >= game.config.visible * 1000) {
      display.textContent = '···';
      return;
    }
    display.textContent = sec(dt);
    raf = requestAnimationFrame(update);
  };
  function begin(key) {
    if (held !== null || button.disabled) return;
    held = key;
    start = performance.now();
    button.classList.add('held');
    grip.textContent = '松手停表';
    update();
  }
  function cancel() {
    if (held === null) return;
    held = null;
    cancelAnimationFrame(raf);
    display.textContent = '0.000';
    grip.textContent = '按住';
    button.classList.remove('held');
  }
  function end(key) {
    if (held !== key || button.disabled) return;
    const ms = Math.round(performance.now() - start);
    cancel();
    display.textContent = sec(ms);
    grip.textContent = '已停表';
    button.disabled = true;
    finish({ ms });
  }
  button.oncontextmenu = (e) => e.preventDefault();
  button.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || held !== null) return;
    button.setPointerCapture(e.pointerId);
    begin(e.pointerId);
  };
  button.onpointerup = (e) => end(e.pointerId);
  button.onlostpointercapture = button.onpointercancel = (e) => {
    if (e.pointerId === held) cancel();
  };
  button.onkeydown = (e) => {
    if (![' ', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (!e.repeat) begin(e.key);
  };
  button.onkeyup = (e) => {
    if ([' ', 'Enter'].includes(e.key)) {
      e.preventDefault();
      end(e.key);
    }
  };
  // Switch control and assistive technology can send clicks without pointer events.
  button.onclick = (e) => {
    if (e.detail === 0 && !button.disabled) {
      if (held === 'click') end('click');
      else begin('click');
    }
  };
  const controller = new AbortController(),
    opts = { signal: controller.signal };
  window.addEventListener('blur', cancel, opts);
  document.addEventListener('visibilitychange', cancel, opts);
  button.addEventListener(
    'blur',
    () => {
      if (typeof held === 'string') cancel();
    },
    opts,
  );
  return () => {
    controller.abort();
    cancel();
  };
}

function ruler(target, players) {
  const extreme = Math.max(
    ...players.map((x) => Math.abs(x.answer.ms - target)),
  );
  const range = Math.max(
    10,
    10 ** Math.floor(Math.log10(Math.max(1, extreme))),
  );
  const span = range * Math.max(1, Math.ceil(extreme / range));
  const min = Math.max(0, target - span),
    max = target + span;
  const pos = (ms) => (100 * (ms - min)) / (max - min);
  const labels = [min, target, max];
  return (
    '<div class="ruler" aria-hidden="true"><div class="rail"></div>' +
    labels
      .map((v, i) => '<span style="left:' + pos(v) + '%">' + sec(v) + '</span>')
      .join('') +
    players
      .map(
        (p, i) =>
          '<i class="pin p' +
          i +
          '" style="left:' +
          pos(p.answer.ms) +
          '%"></i>',
      )
      .join('') +
    '<div class="goal" style="left:' +
    pos(target) +
    '%"></div></div>'
  );
}
export function clockResult(g, players, nick, shared) {
  const [a, b] = players;
  const target = Math.round(g.config.seconds * 1000);
  const subject = shared ? '先手' : '你';
  let title = '',
    note = '谁更接近 ' + g.config.seconds + ' 秒，谁就赢';
  if (b) {
    const { win, gap } = comparison(g, a.answer, b.answer);
    title =
      win === 0
        ? '一样准！'
        : subject + (win > 0 ? '赢了 ' : '输了 ') + digits(gap) + ' 毫秒';
  } else {
    const delta = a.answer.ms - target;
    title =
      delta === 0
        ? '正好 ' + digits(g.config.seconds) + ' 秒'
        : (delta < 0 ? '早了 ' : '晚了 ') + digits(Math.abs(delta)) + ' 毫秒';
    note = '你停在 ' + sec(a.answer.ms) + ' 秒';
  }
  const detail =
    ruler(target, players) +
    '<div class="marks">' +
    players
      .map(
        (p) =>
          '<div><span>' +
          nick(p) +
          '</span><strong>' +
          sec(p.answer.ms) +
          ' 秒</strong><span>差 ' +
          elapsed(errorMs(g, p.answer)) +
          '</span></div>',
      )
      .join('') +
    '</div>';
  return { title, note, detail };
}
