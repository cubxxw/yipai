// The WeChat renderer replaces the page tree. Listen on the stable shell and
// compare game states, never DOM insertions, to decide when to play a reveal.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const canMove = () => !reduced.matches && !document.hidden && !!main.animate;
let tiltCard, tiltFrame, pressed, pressKey, light, lightEffect;
const transitions = new Set();

function resetTilt() {
  cancelAnimationFrame(tiltFrame);
  tiltCard?.classList.remove('tilt');
  tiltCard = null;
}
main.addEventListener('pointermove', (event) => {
  const card = event.target.closest('.game');
  if (card !== tiltCard) resetTilt();
  if (
    !card ||
    event.pointerType !== 'mouse' ||
    !fine.matches ||
    !canMove() ||
    event.buttons ||
    appPage.data.busy
  )
    return;
  tiltCard = card;
  cancelAnimationFrame(tiltFrame);
  tiltFrame = requestAnimationFrame(() => {
    const rect = card.getBoundingClientRect();
    const unit = (n) => Math.min(1, Math.max(0, n));
    const x = unit((event.clientX - rect.x) / rect.width);
    const y = unit((event.clientY - rect.y) / rect.height);
    card.style.setProperty('--pitch', (0.5 - y) * 6 + 'deg');
    card.style.setProperty('--yaw', (x - 0.5) * 8 + 'deg');
    card.style.setProperty('--shine-x', x * 100 + '%');
    card.style.setProperty('--shine-y', y * 76 + '%');
    card.classList.add('tilt');
  });
});
main.addEventListener('pointerleave', resetTilt);

function clearLight() {
  lightEffect?.cancel();
  light?.remove();
  light = lightEffect = null;
}
function press(node, key, event) {
  if (appPage.data.busy || node.hasAttribute('disabled')) return;
  resetTilt();
  clearLight();
  release();
  pressed = node;
  pressKey = key;
  node.classList.add('pressed');
  if (
    !canMove() ||
    !node.matches(
      '.game,.sport,.primary:not(.timing),.glass,.option,.pill,.small',
    )
  )
    return;
  // This non-interactive layer survives the brief busy render only. Never
  // copy the contents of a button (which may include private player data).
  const rect = node.getBoundingClientRect();
  const x = event ? event.clientX - rect.x : rect.width / 2;
  const y = event ? event.clientY - rect.y : rect.height / 2;
  light = document.createElement('div');
  light.className = 'touch-light';
  light.setAttribute('aria-hidden', 'true');
  for (const key of ['left', 'top', 'width', 'height'])
    light.style[key] = rect[key] + 'px';
  light.style.borderRadius = getComputedStyle(node).borderRadius;
  light.style.setProperty('--x', x + 'px');
  light.style.setProperty('--y', y + 'px');
  document.body.append(light);
  const circle = (r) => 'circle(' + r + 'px at ' + x + 'px ' + y + 'px)';
  lightEffect = light.animate(
    [
      { clipPath: circle(3), opacity: 0.84 },
      { clipPath: circle(Math.hypot(rect.width, rect.height)), opacity: 0 },
    ],
    { duration: 315, easing: 'cubic-bezier(.18,.6,.28,1)' },
  );
  lightEffect.onfinish = (e) => {
    if (e.target === lightEffect) clearLight();
  };
}
function release() {
  pressed?.classList.remove('pressed');
  pressed = pressKey = null;
}
function resetEffects() {
  release();
  resetVisuals();
}
function resetVisuals() {
  resetTilt();
  clearLight();
  for (const animation of transitions) animation.cancel();
  transitions.clear();
}
main.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  const node = event.target.closest('[role=button]');
  if (node) press(node, event.pointerId, event);
});
window.addEventListener('pointerup', (e) => {
  if (pressKey === e.pointerId) release();
});
main.addEventListener('pointerout', (e) => {
  if (
    pressed &&
    pressKey === e.pointerId &&
    !pressed.contains(e.relatedTarget)
  ) {
    release();
    clearLight();
  }
});
window.addEventListener('pointercancel', resetEffects);
window.addEventListener('blur', resetEffects);
window.addEventListener(
  'scroll',
  () => {
    if (typeof pressKey === 'number') release();
    resetVisuals();
  },
  { passive: true },
);
document.addEventListener('visibilitychange', resetEffects);
reduced.addEventListener('change', resetVisuals);
fine.addEventListener('change', resetTilt);

function keyboardPress(e) {
  const node = e.currentTarget;
  if (e.isComposing || !['Enter', ' '].includes(e.key)) return;
  e.preventDefault();
  if (e.repeat || node.hasAttribute('disabled') || appPage.data.busy) return;
  if (e.type === 'keydown') {
    press(node, e.key);
    if (e.key === 'Enter') node.click();
  } else if (node === pressed && pressKey === e.key) {
    release();
    if (e.key === ' ') node.click();
  }
}
function enter(node, id, offset, duration) {
  if (!node) return;
  const animation = node.animate(
    [
      { transform: 'translateY(' + offset + 'px)', opacity: 0.85 },
      { transform: 'translateY(0)', opacity: 1 },
    ],
    { id, duration, easing: 'cubic-bezier(.2,.8,.2,1)' },
  );
  transitions.add(animation);
  animation.onfinish = animation.oncancel = () => transitions.delete(animation);
}
// The glint belongs to the finished round, even for a tie or a loss.
function glint(stage) {
  if (!stage) return;
  const ray = document.createElement('div');
  ray.className = 'finish-light';
  ray.setAttribute('aria-hidden', 'true');
  stage.append(ray);
  const effect = ray.animate(
    [
      { transform: 'translateX(-100%)', opacity: 0 },
      { opacity: 1, offset: 0.35 },
      { transform: 'translateX(100%)', opacity: 0 },
    ],
    { id: 'yipai-glint', duration: 520, easing: 'ease-out' },
  );
  transitions.add(effect);
  effect.onfinish = effect.oncancel = () => {
    ray.remove();
    transitions.delete(effect);
  };
}
function hallTransition(prev, next) {
  const room = next.room;
  const moved =
    prev.screen !== next.screen ||
    prev.room?.id !== room?.id ||
    prev.room?.seq !== room?.seq ||
    prev.accountState?.mode !== next.accountState?.mode;
  const joinedWithPick =
    prev.screen === 'preview' &&
    prev.picking != null &&
    prev.preview?.id === room?.id &&
    prev.preview?.hand?.seq === room?.seq;
  const reveal =
    (!moved || joinedWithPick) &&
    next.screen === 'room' &&
    room?.sealed &&
    !prev.room?.sealed &&
    room.done &&
    prev.me?.id === next.me?.id;
  if (moved || reveal || next.running) resetEffects();
  if (!prev.loaded || !canMove() || next.busy || next.running) return;
  if (reveal) {
    glint(main.querySelector('.finished'));
    enter(main.querySelector('.finished .front'), 'yipai-reveal', 4, 220);
    enter(main.querySelector('.scoreboard'), 'yipai-scores', 7, 180);
  } else if (moved) {
    enter(
      main.querySelector(
        '.stage,.intro,.welcome,.library,.sync-head,.h1,.heading',
      ),
      'yipai-enter',
      6,
      160,
    );
  }
}
