// Prefer the configured DevTools binaries. The official npm compiler also
// supports building the web hall on hosts without the WeChat desktop app.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
const installed =
  '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec';
const platform = { darwin: 'mac', linux: 'linux', win32: 'windows' }[
  process.platform
];
export const tools =
  process.env.WECHAT_COMPILERS ||
  (existsSync(join(installed, 'wcc'))
    ? installed
    : resolve(
        'node_modules/miniprogram-compiler/bin',
        platform || process.platform,
      ));
