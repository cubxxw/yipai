import { build, stop } from 'esbuild';
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root = resolve('wechat/miniprogram'),
  out = resolve(process.env.YIPAI_MINI_OUT || 'dist/wechat');
const wxdir =
  process.env.WECHAT_COMPILERS ||
  '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec';
const read = (p) => readFileSync(join(root, p), 'utf8');
const save = (f, v) => writeFileSync(join(out, f), v);
const png = pathToFileURL(join(root, 'art/race.webp')).href;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
try {
  // Static card. No names, scores, account IDs or dates embedded in artwork.
  const card = await browser.newPage({ viewport: { width: 650, height: 520 } });
  const sheet = `<!DOCTYPE html><meta charset="utf-8"><style>body{margin:0;background:#07112e url('${png}') 87% center/cover;width:650px;height:520px;font:700 52px/1.24 'PingFang SC',sans-serif;color:white}main{padding:40px 44px;height:100%;background:linear-gradient(140deg,#07112ef7,#07112eb3 31%,transparent 68%);box-sizing:border-box}b{color:#ffda66}small{font:600 23px 'PingFang SC',sans-serif;display:block;margin-bottom:16px;letter-spacing:2px}img{width:39px;vertical-align:-4px}</style><main><small><img src="${pathToFileURL(join(root, 'art/logo.svg')).href}"> 一拍　·　好友步数赛</small>走过的七天，<br>你能赢我<b>几天？</b></main>`;
  save('share.html', sheet);
  await card.goto(pathToFileURL(join(out, 'share.html')).href);
  await card.screenshot({ path: join(out, 'share.jpg'), quality: 91 });
  await card.close();
  const files = readdirSync(root, { recursive: true })
    .filter((f) => statSync(join(root, f)).isFile())
    .sort();
  for (const f of files.filter((x) => x.endsWith('.json'))) JSON.parse(read(f));
  const pages = JSON.parse(read('app.json')).pages;
  const route = 'pages/week/index';
  assert.ok(pages.includes(route));
  const compile = (tool, args) =>
    execFileSync(join(wxdir, tool), args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8000000,
    });
  for (const page of pages.filter((p) => p !== route)) {
    assert.match(compile('wcc', ['-cc', '0', './' + page + '.wxml']), /\$gwx=/);
    const json = JSON.parse(read(page + '.json'));
    assert.ok(
      !json.backgroundTextStyle ||
        ['light', 'dark'].includes(json.backgroundTextStyle),
    );
    await build({
      entryPoints: [join(root, page + '.js')],
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      target: 'es2018',
    });
  }
  const wxml = compile('wcc', ['-cc', '0', './' + route + '.wxml']);
  assert.match(wxml, /\$gwx=/);
  save('wxml.js', wxml);
  // Standalone wcsc emits one stylesheet per call. No shared imports yet.
  const styles = ['app', route].map((p, i) => {
    const css = compile('wcsc', ['-js', './' + p + '.wxss']).replace(
      /^%s$/m,
      '',
    );
    assert.match(css, /setCssToHead\(/);
    save(i ? 'page.wxss.js' : 'app.wxss.js', css);
    return css;
  });
  const {
    outputFiles: [js],
  } = await build({
    stdin: {
      contents: "require('./app.js');require('./" + route + ".js')",
      resolveDir: root,
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2018'],
  });
  save('app-service.js', js.contents);
  const art = {};
  for (const f of files.filter((x) => x.startsWith('art/'))) {
    const mime = f.endsWith('svg')
      ? 'svg+xml'
      : f.endsWith('jpg')
        ? 'jpeg'
        : 'webp';
    art['/' + f] =
      'data:image/' +
      mime +
      ';base64,' +
      readFileSync(join(root, f)).toString('base64');
  }
  const poly = readFileSync(new URL('mini-view.js', import.meta.url), 'utf8');
  const app = `<!DOCTYPE html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>一拍 · 离线体验</title>
 <style>body{margin:0;background:#07112e;-webkit-font-smoothing:antialiased}wx-view,wx-page,wx-image,wx-button{display:block}wx-image{background-size:cover;background-position:center}wx-image.logo{background-size:contain;background-repeat:no-repeat}wx-button{cursor:pointer;text-align:center}wx-button:active{opacity:.7}main{max-width:490px;margin:auto}iframe{display:block;border:0;width:390px;height:min(844px,100dvh);background:#0a132e;border-radius:26px}body.frame{background:#171f34;min-height:100vh;display:grid;place-items:center}</style><main></main>
 <script>if(innerWidth>520 && self===top && !location.search){document.body.className='frame';document.body.innerHTML='<iframe title="离线示例" src="?demo"></iframe>'}else{
 window.__rpxWidth=innerWidth;
 window.__checkDeviceWidth__=()=>innerWidth;
 const images=${JSON.stringify(art)};
 ${wxml}
 ${styles.join('\n').replaceAll('window.screen.width', 'window.innerWidth')}
 ${poly}
 ${js.text}
 appPage.onLoad({});appPage.onShow();
 }</script></html>`;
  save('demo.html', app);
  const manifest = files.map((f) => ({
    file: f,
    size: statSync(join(root, f)).size,
    sha256: createHash('sha256')
      .update(readFileSync(join(root, f)))
      .digest('hex'),
  }));
  save('manifest.json', JSON.stringify(manifest, null, 2));
  console.log(
    'WeChat wcc + wcsc + esbuild',
    manifest.length,
    'files',
    manifest.reduce((n, f) => n + f.size, 0),
    'bytes',
    out,
  );
  if (process.argv.includes('--check')) {
    const desktop = await browser.newPage({
      viewport: { width: 1024, height: 920 },
    });
    await desktop.goto(pathToFileURL(join(out, 'demo.html')).href);
    await desktop
      .frameLocator('iframe')
      .locator('.secondary')
      .click({ timeout: 5000 });
    assert.match(
      await desktop.frameLocator('iframe').locator('.title').innerText(),
      /8,412/,
    );
    await desktop.close();
    console.log('PASS offline desktop frame → first result');
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [430, 932],
      [375, 667],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        screen: { width, height },
      });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.goto(pathToFileURL(join(out, 'demo.html')).href);
      const snap = async (name, has) => {
        assert.deepEqual(errors, []);
        await page.waitForSelector('wx-view.' + name, { timeout: 1600 });
        const text = await page.locator('body').innerText();
        assert.ok(text.includes(has), name + ' missing ' + has + ' ' + text);
        const size = await page.evaluate(() => ({
          w: document.documentElement.scrollWidth,
          h: document.documentElement.scrollHeight,
          overflow: [
            ...document.querySelectorAll('.cell,.total,.primary,.headline'),
          ]
            .filter((x) => x.scrollWidth > x.clientWidth + 1)
            .map((n) => n.textContent),
        }));
        assert.ok(size.w <= width, JSON.stringify(size));
        assert.deepEqual(size.overflow, []);
        console.log(width, name, size.h);
        if (width === 390 || width === 320) {
          await page.evaluate(() =>
            Promise.all(document.getAnimations().map((a) => a.finished)),
          );
          await page.screenshot({
            path: join(out, width + '-' + name + '.png'),
            fullPage: true,
          });
        }
      };
      const tap = async (s) => page.locator(s).first().click({ timeout: 2000 });
      await snap('welcome', '哪一天');
      await tap('.primary');
      await snap('mine', '47,820');
      await tap('.barcell');
      assert.match(await page.locator('.title').innerText(), /7,123/);
      await tap('.primary');
      await snap('invite', '阿夏');
      await tap('.primary');
      await snap('pair', '8,412');
      await tap('.cell');
      assert.match(await page.locator('.desc').innerText(), /周一/);
      await tap('.primary');
      assert.match(await page.locator('.desc').innerText(), /昨天/);
      assert.match(await page.locator('.phase').innerText(), /已结算 3 天/);
      assert.match(await page.locator('.cell.today').innerText(), /进行中/);
      await tap('.link');
      await snap('history', '进行中');
      await tap('.row');
      await tap('.sample');
      assert.ok(await page.locator('.welcome').count());
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
} finally {
  await stop();
  await browser.close();
}
