const ticks = Array.from(
  { length: 60 },
  (_, i) => '<i style="--angle:' + i * 6 + 'deg"></i>',
).join('');

export const dialFace =
  '<span class="rim" aria-hidden="true">' +
  ticks +
  '<svg viewBox="0 0 24 24"><path d="m12 0 3.45 7.96 8.55.76-6.5 5.72L19.4 23 12 18.5 4.6 23l1.9-8.56L0 8.72l8.55-.76Z"/></svg></span><strong>0.000</strong><span class="grip">开始计时</span>';
