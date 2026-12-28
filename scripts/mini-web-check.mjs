import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const prod = process.argv.includes('--live');
const base = prod ? 'https://yipai.roamorrow.com' : 'http://localhost:3001';
const output = process.env.YIPAI_MINI_OUT || 'dist/wechat';
const shots = path.join(output, 'screens');
fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
});
try {
  for (let [width, height] of [
    [390, 844],
    [320, 568],
    [375, 667],
    [430, 932],
    [1280, 850],
  ]) {
    let p = await browser.newPage({
      viewport: { width, height },
      isMobile: width <= 430,
      hasTouch: width <= 430,
    });
    p.setDefaultTimeout(4500);
    let errors = [],
      api = [];
    p.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    p.on('console', (x) => {
      if (x.type() === 'error') {
        errors.push(x.text());
        console.log(x.text().slice(0, 200));
      }
    });
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.url(), r.status()]);
    });
    p.on('request', (r) => {
      if (r.url().includes('/api/')) api.push(r.url());
    });
    if (!prod)
      await p.route('**/*', (route) => {
        const name = new URL(route.request().url()).pathname.slice(1);
        const f = path.join(
          name.startsWith('art/') ? 'public' : path.join(output, 'web'),
          name,
        );
        if (
          !/^(?:week[.]html|mini-[0-9a-f]{16}[.]mjs|art\/[a-z0-9-]+[.](?:svg|webp))$/.test(
            name,
          ) ||
          !fs.existsSync(f)
        )
          return route.abort();
        return route.fulfill({
          path: f,
          headers: {
            'Content-Security-Policy':
              "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
            'Content-Type': {
              html: 'text/html; charset=utf-8',
              mjs: 'text/javascript',
              webp: 'image/webp',
              svg: 'image/svg+xml',
            }[name.split('.').pop()],
          },
        });
      });
    await p.goto(base + '/week.html', { waitUntil: 'load', timeout: 24000 });
    async function stage(name, t) {
      await p.locator('.primary').first().waitFor();
      assert.match(await p.locator('body').innerText(), t);
      let s = await p.evaluate(() => ({
        w: document.documentElement.scrollWidth,
        h: document.documentElement.scrollHeight,
        b: document.querySelector('.primary').getBoundingClientRect().bottom,
        over: [...document.querySelectorAll('.primary,.nav,.headline,.cell')]
          .filter((x) => x.scrollWidth > x.clientWidth + 1)
          .map((x) => x.textContent),
      }));
      assert(s.w <= width && s.over.length === 0, JSON.stringify(s));
      console.log(
        width,
        name,
        Math.round(s.b),
        s.h,
        await p.locator('.primary').innerText(),
      );
      assert(s.b <= height + 1);
      await p.evaluate(async () => {
        const img = new Image();
        img.src = getComputedStyle(
          document.querySelector('.land'),
        ).backgroundImage.split('"')[1];
        await img.decode();
        if (!img.naturalWidth) throw Error('missing art');
      });
      await p.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished)),
      );
      if ([320, 390, 1280].includes(width))
        await p.screenshot({
          path:
            shots + '/' + (prod ? 'live-' : '') + width + '-' + name + '.png',
          fullPage: true,
        });
      assert.deepEqual(errors, []);
      assert.deepEqual(api, []);
    }
    const tap = async (sel) => p.locator(sel).first().click();
    await stage('invite', /揭晓我和阿夏的比分/);
    await tap('.primary');
    await stage('pair', /8,412/);
    await tap('.cell');
    assert.match(await p.locator('.desc').innerText(), /周一/);
    await tap('.primary');
    await stage('live', /已结算 3 天/);
    await tap('.primary');
    assert.match(await p.locator('body').innerText(), /进行中/);
    await tap('.sample');
    await tap('.primary');
    assert.match(await p.locator('body').innerText(), /47,820/);
    await tap('.primary');
    await tap('.primary');
    assert.deepEqual(errors, []);
    assert.deepEqual(api, []);
    assert.equal(await p.locator('.real').getAttribute('href'), '/mini.html');
    if (prod && width === 390) {
      await tap('.real');
      await p.locator('.intro .primary').waitFor({ timeout: 25000 });
      console.log('PASS real rooms entry');
      assert.match(await p.locator('body').innerText(), /开房间|回到房间/);
      assert.deepEqual(errors, []);
    }
    await p.close();
  }
} finally {
  await browser.close();
}
