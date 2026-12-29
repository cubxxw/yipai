export const duoCards = [
  ['twist', '加一关', '出题考朋友的 Agent'],
  ['exam', '换机考', '两个 Agent 同题对决'],
  ['reel', '返片', '各选视频里最爱的一秒'],
].map(([id, title, desc]) => ({
  id,
  kind: id,
  title,
  desc,
  official: true,
  duo: true,
}));
