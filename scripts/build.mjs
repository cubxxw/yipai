import './build-client.mjs';
// One versioned browser module. CSS remains in HTML for the first paint.
import { build, transform } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const src = (name) => readFileSync(join('public', name), 'utf8');
const html = src('index.html');
const source = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)]
  .map((m) => src(m[1]))
  .join('\n');
const { code: css } = await transform(source, {
  loader: 'css',
  minify: true,
  target: 'safari15',
});
const {
  outputFiles: [bundle],
} = await build({
  entryPoints: ['public/main.mjs'],
  format: 'esm',
  bundle: true,
  write: false,
  minify: true,
  target: ['safari15', 'chrome100', 'firefox100'],
  charset: 'utf8',
});
const filename =
  'app-' +
  createHash('sha256').update(bundle.contents).digest('hex').slice(0, 16) +
  '.mjs';
mkdirSync('dist', { recursive: true });
writeFileSync(join('dist', filename), bundle.contents);
writeFileSync(
  'dist/index.html',
  html
    .replace(/<link rel="stylesheet"[^>]*>/g, '')
    .replace(
      '</head>',
      '<link rel="modulepreload" href="' +
        filename +
        '"><style>' +
        css +
        '</style></head>',
    )
    .replace('src="main.mjs"', 'src="' + filename + '"'),
);
console.log(filename, bundle.contents.length, 'bytes');

// Ship the same player entry point as mini:web, without requiring Chrome.
await import('./hall-build.mjs');
