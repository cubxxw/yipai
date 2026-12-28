import { build, stop } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const cwd = resolve('wechat/miniprogram'),
  dest = resolve(process.env.YIPAI_MINI_OUT || 'dist/wechat', 'web');
const tools =
  process.env.WECHAT_COMPILERS ||
  '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec';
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
      .replaceAll(
        'window.screen.width',
        'document.querySelector("main").clientWidth',
      ),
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
const viewer = readFileSync(
  new URL('./hall-browser.js', import.meta.url),
  'utf8',
);
const script = `(function(){
window.__checkDeviceWidth__=()=>document.querySelector('main').clientWidth;
${wxml}
${css}
${viewer}
${js.text}
appPage.onLoad(invite());appPage.onShow();
})();`;
const filename =
  'hall-' +
  createHash('sha256').update(script).digest('hex').slice(0, 16) +
  '.mjs';
const html = `<!DOCTYPE html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>一拍 · 和朋友一起玩</title><meta name="theme-color" content="#080f23">
<meta name="description" content="开一个房间，和朋友猜默契、比手感，或约一周比赛。换游戏不用重新拉人。">
<link rel="icon" href="/art/logo.svg"><link rel="preload" href="/art/scene.webp" as="image">
<style>
body{background:#060c1c;margin:0;color:#fffaf2;font-family:-apple-system,"PingFang SC",sans-serif;-webkit-font-smoothing:antialiased}
main{display:block;max-width:480px;margin:0 auto}
wx-view,wx-image,wx-button{display:block}
wx-image{background-size:cover;background-position:50% 50%}
wx-image.sky{background-position:50% 62%}
wx-image.mark{background-size:contain;background-repeat:no-repeat}
[role=button]{cursor:pointer;text-align:center;touch-action:manipulation;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
[role=button]:active{opacity:.73}
input{color-scheme:dark;width:100%;font-family:inherit}input:focus{outline:2px solid #ffda66;outline-offset:1px}
input::placeholder{color:#98a9cb}
output{position:fixed;bottom:45px;left:50%;transform:translateX(-50%);background:white;color:#080f23;padding:13px 20px;border-radius:14px;box-shadow:0 6px 28px #07102577;font-size:14px;width:max-content;max-width:75vw}
</style></head>
<body><main><noscript>请开启 JavaScript 玩一拍</noscript></main><output hidden aria-live="polite"></output><script src="/${filename}"></script></body></html>`;
mkdirSync(dest, { recursive: true });
writeFileSync(join(dest, filename), script);
writeFileSync(join(dest, 'mini.html'), html);
console.log('Yipai rooms', filename, script.length);
