import { tools } from './wechat-tools.mjs';
import { build, stop } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const cwd = resolve('wechat/miniprogram'),
  dest = resolve(process.env.YIPAI_MINI_OUT || 'dist/wechat', 'web');

const route = './pages/hall/index';
const compile = (tool, ...args) =>
  execFileSync(join(tools, tool), args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 8000000,
  });
const wxml = compile('wcc', '-cc', '0', route + '.wxml');
const css = ['./app', route]
  .map((name) =>
    compile('wcsc', '-js', name + '.wxss')
      .replace(/^%s$/m, '')
      .replaceAll('wx-input', 'input')
      .replaceAll('window.screen.width', 'hallWidth()'),
  )
  .join('\n');
const {
  outputFiles: [js],
} = await build({
  entryPoints: [join(cwd, route + '.js')],
  bundle: true,
  write: false,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2018',
  plugins: [
    {
      name: 'web',
      setup(b) {
        b.onLoad({ filter: /\/hall-transport\.js$/ }, () => ({
          contents: 'module.exports=window.YipaiBrowser;',
        }));
      },
    },
  ],
});
await stop();
import { watchInvites } from '../public/shared/invites.mjs';
import { dialFace } from '../public/shared/dial.mjs';
const viewer = readFileSync(
  new URL('./hall-browser.js', import.meta.url),
  'utf8',
);
const script = `(function(){
// Keep phone-relative sizes bounded when the web layout expands.
const hallWidth=()=>Math.min(480,document.querySelector('main').clientWidth);
window.__checkDeviceWidth__=hallWidth;
${wxml}
${css}
${readFileSync(new URL('./hall-account.js', import.meta.url), 'utf8')}
const dialFace = ${JSON.stringify(dialFace)};
${watchInvites.toString()}
${viewer}
${readFileSync(new URL('./hall-motion.js', import.meta.url), 'utf8')}
${js.text}
appPage.onLoad(invite());appPage.onShow();
})();`;
const filename =
  'hall-' +
  createHash('sha256').update(script).digest('hex').slice(0, 16) +
  '.mjs';
const webStyles = readFileSync(
  new URL('./hall-web.css', import.meta.url),
  'utf8',
);
const html = `<!DOCTYPE html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>一拍 · 和朋友一起玩</title><meta name="theme-color" content="#080f23">
<meta name="description" content="开一个房间，和朋友猜默契、比手感，或约一周比赛。换游戏不用重新拉人。">
<link rel="icon" href="/art/logo.svg"><link rel="preload" href="/art/scene.webp" as="image">
<style>
body{background:#080f23;margin:0;color:#fffaf2;font-family:-apple-system,"PingFang SC",sans-serif;-webkit-font-smoothing:antialiased}
main{display:block}
wx-view,wx-image,wx-button{display:block}
wx-image{background-size:cover;background-position:50% 50%}
wx-image.sky{background-position:50% 45%}
wx-image.mark{background-size:contain;background-repeat:no-repeat}
[role=button]{cursor:pointer;text-align:center;touch-action:manipulation;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
[role=button][aria-disabled=true]{cursor:default}
input{color-scheme:dark;width:100%;font-family:inherit}input:focus{outline:2px solid #ffda66;outline-offset:1px}
input::placeholder{color:#98a9cb}
output{position:fixed;bottom:45px;left:50%;transform:translateX(-50%);background:white;color:#080f23;padding:13px 20px;border-radius:14px;box-shadow:0 6px 28px #07102577;font-size:14px;width:max-content;max-width:75vw}
${readFileSync(new URL('../public/dial.css', import.meta.url), 'utf8')}
${webStyles}
</style></head>
<body><header id="desk-nav"></header><main><noscript>请开启 JavaScript 玩一拍</noscript></main><div id="turn-status" role="status" aria-atomic="true"></div><output hidden aria-live="polite"></output><script src="/${filename}"></script></body></html>`;
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, filename), script);
writeFileSync(join(dest, 'mini.html'), html);
console.log('Yipai rooms', filename, script.length);
