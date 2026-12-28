export function sparks(canvas, palette) {
  const ctx = canvas.getContext('2d'),
    reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const ext = (n, l, h) => Math.max(l, Math.min(h, n));
  let tracking = false,
    trail = [];
  let W,
    H,
    ratio,
    launches = [],
    dots = [],
    effectFrame,
    flare = [],
    fadeOn = 0,
    glows = [],
    paired = false;
  function resetFX() {
    cancelAnimationFrame(effectFrame);
    effectFrame = 0;
    dots = [];
    launches = [];
    flare = [];
    fadeOn = 0;
    glows = [];
    paired = false;
    if (W) ctx.clearRect(0, 0, W, H);
  }
  function color(i) {
    return palette[i % palette.length];
  }
  function toPx(p) {
    return [W * p[0], H * p[1]];
  }
  function comet(a, b, t, i, custom = []) {
    launches.push({
      a: toPx(a),
      b: toPx(b),
      t: performance.now() + t,
      span: reduce ? 0 : Math.max(430, (a[1] - b[1]) * 850),
      i,
      custom,
    });
    ensureFrame();
  }
  function burst(x, y, t, index, custom) {
    const r = W * (0.185 + Math.random() * 0.102);
    if (!custom.length) flare.push({ x, y, t, c: color(index) });
    for (let i = 0; i < (custom.length ? 52 : 116); i++) {
      const angle = i * 2.39996,
        speed =
          r *
          (0.42 + 0.92 * Math.pow(Math.random(), 0.42)) *
          (custom.length ? 0.63 : 1);
      dots.push({
        x,
        y,
        start: t + (custom.length ? i * 6 : 0),
        dx: speed * Math.cos(angle),
        dy: speed * Math.sin(angle),
        life: 1060 + Math.random() * 900,
        sz: Math.random() * 1.2 + 0.88,
        c:
          i % 6 === 0
            ? '#fff9d7'
            : i % 4 === 0
              ? color(index + 1)
              : color(index),
      });
    }
    if (custom.length) {
      const xs = custom.map((v) => v[0] * W),
        ys = custom.map((v) => v[1] * H);
      const midx = (Math.max(...xs) + Math.min(...xs)) / 2,
        midy = (Math.max(...ys) + Math.min(...ys)) / 2;
      const scale = ext(
        Math.min(
          (W * (paired ? 0.4 : 0.68)) /
            Math.max(1, Math.max(...xs) - Math.min(...xs)),
          (H * (paired ? 0.23 : 0.29)) /
            Math.max(1, Math.max(...ys) - Math.min(...ys)),
        ),
        0.15,
        4,
      );
      glows.push({
        t,
        idx: index,
        pts: xs.map((vx, i) => [
          (x + (vx - midx) * scale) / W,
          (y + (ys[i] - midy) * scale) / H,
        ]),
      });
      const count = Math.min(315, Math.max(90, custom.length * 4));
      for (let i = 0; i < count; i++) {
        const q = ((custom.length - 1) * i) / count,
          j = Math.floor(q),
          s = q - j;
        const X = (xs[j] + (xs[j + 1] - xs[j]) * s - midx) * scale,
          Y = (ys[j] + (ys[j + 1] - ys[j]) * s - midy) * scale;
        dots.push({
          x,
          y,
          start: t,
          dx: X,
          dy: Y,
          life: 2400 + Math.random() * 520,
          sz: 1.3 + Math.random(),
          c: i % 5 ? color(index * 2) : '#ffffff',
          ink: true,
        });
      }
    }
  }
  function ensureFrame() {
    if (!effectFrame) effectFrame = requestAnimationFrame(paint);
  }
  function paintLine(stroke, opacity) {
    if (stroke.length < 1) return;
    ctx.save();
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#ffc96c';
    ctx.shadowBlur = 13;
    ctx.strokeStyle = '#fff3b7';
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    stroke.forEach((p, i) =>
      i ? ctx.lineTo(...toPx(p)) : ctx.moveTo(...toPx(p)),
    );
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(...toPx(stroke.at(-1)), 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function paint(now) {
    effectFrame = 0;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    launches = launches.filter((l) => {
      if (now < l.t) return true;
      const k = l.span ? (now - l.t) / l.span : 1;
      if (k >= 1) {
        burst(...l.b, now, l.i, l.custom.length > 1 ? l.custom : []);
        return false;
      }
      const loc = (p) => [
        l.a[0] +
          (l.b[0] - l.a[0]) * p +
          Math.sin(Math.PI * p) * W * 0.038 * (l.i % 2 ? 1 : -1),
        l.a[1] + (l.b[1] - l.a[1]) * (1 - (1 - p) ** 1.6),
      ];
      for (let j = 0; j < 22; j++) {
        const v = k - j * 0.011;
        if (v < 0) break;
        const [x, y] = loc(v);
        ctx.fillStyle = j ? color(l.i) : '#fff5ba';
        ctx.globalAlpha = (1 - j / 22) * 0.9;
        ctx.beginPath();
        ctx.arc(
          x + Math.random() * 1.5,
          y + Math.random() * 2,
          2.5 - j * 0.103,
          0,
          6.29,
        );
        ctx.fill();
      }
      return true;
    });
    flare = flare.filter((a) => {
      const f = (now - a.t) / 850;
      if (f >= 1) return false;
      const grad = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, W * 0.22);
      grad.addColorStop(0, a.c);
      grad.addColorStop(1, a.c + '00');
      ctx.globalAlpha = (1 - f) ** 3 * 0.45;
      ctx.fillStyle = grad;
      ctx.fillRect(a.x - W * 0.24, a.y - W * 0.24, W * 0.48, W * 0.48);
      return true;
    });
    const gravity = H * 0.067;
    dots = dots.filter((d) => {
      const ms = now - d.start;
      if (ms < 0) return true;
      const k = ms / d.life;
      if (k >= 1) return false;
      const t = ms / 1000;
      const pos = (t) => {
        const f = 1 - Math.exp(-(d.ink ? 5.6 : 2.1) * t);
        return [
          d.x + d.dx * f,
          d.y + d.dy * f + gravity * t * t * (d.ink ? 0.052 : 0.53),
        ];
      };
      const [x, y] = pos(t),
        [u, v] = pos(Math.max(0, t - 0.056));
      ctx.globalAlpha =
        (d.ink ? ext(2.3 - k * 2.5, 0, 1) : (1 - k) ** 1.28) *
        (k > 0.38 ? 0.68 + Math.random() * 0.32 : 1);
      ctx.lineCap = 'round';
      ctx.lineWidth = d.sz;
      ctx.strokeStyle = d.c;
      ctx.beginPath();
      ctx.moveTo(u, v);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = d.c;
      ctx.beginPath();
      ctx.arc(x, y, d.sz * 0.77, 0, Math.PI * 2);
      ctx.fill();
      if (d.ink || k < 0.7) {
        ctx.globalAlpha *= 0.125;
        ctx.beginPath();
        ctx.arc(x, y, d.sz * 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      return true;
    });
    ctx.restore();
    if (fadeOn && now - fadeOn > 450) fadeOn = 0;
    for (const glow of glows)
      if (!tracking && now - glow.t > 1050) {
        const alpha = Math.min(0.67, (now - glow.t - 1050) / 1450);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.shadowColor = '#ffac47';
        ctx.shadowBlur = 7;
        ctx.strokeStyle = color(glow.idx * 2);
        ctx.lineWidth = 1.4;
        ctx.setLineDash([1.5, 3]);
        ctx.lineCap = 'round';
        ctx.beginPath();
        glow.pts.forEach((p, i) =>
          i ? ctx.lineTo(...toPx(p)) : ctx.moveTo(...toPx(p)),
        );
        ctx.stroke();
        ctx.restore();
      }
    if (tracking || fadeOn)
      paintLine(trail, tracking ? 1 : 1 - (now - fadeOn) / 450);
    if (launches.length || dots.length || fadeOn || tracking) ensureFrame();
  }

  function size() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * ratio;
    canvas.height = H * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  size();
  return {
    draw(points) {
      ctx.clearRect(0, 0, W, H);
      paintLine(points, 1);
    },
    now(points, i = 0, t = 0, together = false) {
      paired = together;
      if (reduce) {
        paintLine(points, 1);
        return;
      }
      comet(
        [i ? 0.74 : 0.25, 0.86],
        paired ? [i ? 0.716 : 0.284, i ? 0.55 : 0.431] : [0.5, 0.464],
        t,
        i,
        points,
      );
    },
    clear: resetFX,
  };
}
