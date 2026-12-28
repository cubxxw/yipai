// Publish only the example. Never include the WeChat transport, config or a real invite.
import { build, stop } from 'esbuild';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
const compiled = resolve(process.env.YIPAI_MINI_OUT || 'dist/wechat');
const out = join(compiled, 'web');
const root = resolve('wechat/miniprogram');
const load = (name) => readFileSync(join(compiled, name), 'utf8');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const route = 'pages/week/index';
const art = {};
for (const { file, sha256 } of JSON.parse(load('manifest.json'))) {
  assert.equal(
    hash(readFileSync(join(root, file))),
    sha256,
    'Recompile ' + file,
  );
  if (/^art\/[\w-]+\.(svg|webp)$/.test(file)) {
    assert.equal(hash(readFileSync(join('public', file))), sha256, file);
    art['/' + file] = '/' + file;
  }
}
const {
  outputFiles: [page],
} = await build({
  entryPoints: [join(root, route + '.js')],
  platform: 'browser',
  format: 'iife',
  target: 'es2018',
  bundle: true,
  write: false,
  minify: true,
  plugins: [
    {
      name: 'sample-only',
      setup(b) {
        b.onLoad({ filter: /\/config\.js$/ }, () => ({
          contents: "module.exports = {endpoint:''}",
        }));
        b.onLoad({ filter: /\/utils\/transport\.js$/ }, () => ({
          contents:
            "module.exports = { isTourist: () => true, call: () => { throw Error('示例不联网') } }",
        }));
      },
    },
  ],
});
await stop();
assert.doesNotMatch(
  page.text,
  /getWeRunData|liveAppId|https?:\/\/|wx\.request/,
);
const renderer = readFileSync(new URL('mini-view.js', import.meta.url), 'utf8');
const sheet = [load('app.wxss.js'), load('page.wxss.js')]
  .join('\n')
  .replaceAll(
    'window.screen.width',
    'document.querySelector("main").clientWidth',
  )
  .replaceAll('133.34vw', 'min(133.34vw, 573.36px)')
  .replaceAll('@media (min-width: 520px)', '@media not all')
  .replaceAll('100vh', 'var(--screen-height)');
const script = `(function(){
  window.__checkDeviceWidth__ = () => document.querySelector('main').clientWidth;
  const images = ${JSON.stringify(art)};
  ${load('wxml.js')}
  ${sheet}
  ${renderer}
  ${page.text}
  const setData = appPage.setData;
  appPage.setData = patch => {
    setData(patch);
    const nav = document.querySelector('.nav');
    if (!nav) return;
    const link = document.createElement('a');
    link.href = '/mini.html';
    link.className = 'real';
    link.textContent = '回一拍大厅 ›';
    nav.appendChild(link);
    const hint = document.querySelector('.pair .hint');
    if (hint) hint.textContent = appPage.data.pair.live ? '模拟进度 · 今天还没结束' : '阿夏想再比一周，试试看';
  };
  appPage.onLoad(location.search==='?home'?{}:{demo:'invite'});
  appPage.onShow();
  let w = window.innerWidth;
  addEventListener('resize',()=>{if(w!==window.innerWidth){
    w=window.innerWidth;
    deviceWidth=document.querySelector('main').clientWidth;
    for(const update of window.__rpxRecalculatingFuncs__) update({width:deviceWidth});
  }});
})();`;
const file = 'mini-' + hash(script).slice(0, 16) + '.mjs';
mkdirSync(out, { recursive: true });
writeFileSync(join(out, file), script);
writeFileSync(
  join(out, 'week.html'),
  `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="theme-color" content="#07112e">
<title>一拍 · 好友步数赛试玩</title>
<meta name="description" content="和阿夏比一周，每天走得多的人拿下一分。示例试玩，无需微信运动授权。">
<link rel="icon" href="/art/logo.svg"><link rel="preload" as="image" href="/art/race.webp" fetchpriority="high">
<link rel="preload" as="image" href="/art/night.webp">
<link rel="preload" as="image" href="/art/meet.webp" fetchpriority="low">
<style>
:root{--screen-height:100vh}
@supports(height:100dvh){:root{--screen-height:100dvh}}
body{margin:0;background:#060c1e;color:#fffaf2;font-family:-apple-system,"PingFang SC",sans-serif;-webkit-font-smoothing:antialiased}
wx-view,wx-page,wx-image,wx-button{display:block}
wx-image{background-size:cover;background-position:center}
wx-image.logo{background-size:contain;background-repeat:no-repeat}
wx-button{cursor:pointer;text-align:center;touch-action:manipulation}
wx-button:active{opacity:.7}
main{max-width:430px;margin:auto;overflow:hidden}
.real{color:#ffdf88;font:500 13px/44px -apple-system,sans-serif;text-decoration:none;margin-left:auto;margin-right:5%;white-space:nowrap}
main .nav{padding-top:8px!important;height:54px!important}
@media(max-width:360px){.real{font-size:12px}main .link{padding:0 7px}}
</style></head><body><main><noscript>请开启 JavaScript 试玩一拍。</noscript></main><script src="/${file}"></script></body></html>`,
);
console.log('Web trial', out, file);
