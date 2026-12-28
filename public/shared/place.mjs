export function place(p, scene) {
  const [x, y] = p;
  if (y < 0.283) return 8;
  if ((y >= 0.762 && x < 0.62) || y > 0.843) return 5;
  if (y < 0.38 && !(x > 0.76 && x < 0.89 && y > 0.35)) return 7;
  if (x > 0.69 && y < 0.516) return 0;
  if (y >= 0.55 && y < 0.76 && x < 0.395) return 2;
  if (y >= 0.59 && x > 0.68) return 3;
  if (y > 0.506 && y < 0.59 && x > 0.565 && x < 0.688) return 4;
  if (y >= 0.512 && x >= 0.395 && x < 0.997) return 6;
  if (x < 0.4 && y < 0.55) return 1;
  if (x >= 0.4 && x < 0.69 && y < 0.464) return 9;
  let best = 0,
    low = 9;
  scene.locations.forEach(({ at }, i) => {
    const d = Math.hypot(x - at[0], (y - at[1]) * 1.95);
    if (d < low) {
      best = i;
      low = d;
    }
  });
  return best;
}
