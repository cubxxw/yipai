import { isIP } from 'node:net';
import { requireOK as ok } from '../public/shared/rules.mjs';

// Cloud mode is an explicit, single HTTPS origin behind a loopback tunnel.
// Do not infer it from the Host header or forward the local creator's authority.
export function cloudPolicy(origin) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || url.port)
    throw Error(
      'YIPAI_ORIGIN must be an HTTPS origin without a trailing slash',
    );
  const windows = new Map();
  function allow(bucket, limit) {
    const minute = Math.floor(Date.now() / 60000);
    const old = windows.get(bucket);
    if (!old || old.minute !== minute) {
      if (windows.size >= 32000) {
        for (const [k, v] of windows) if (v.minute < minute) windows.delete(k);
        ok(windows.size < 32000, '服务繁忙，请稍后再试。', 503);
      }
      windows.set(bucket, { minute, count: 1 });
    } else {
      ok(++old.count <= limit, '操作太快，请稍后再试。', 429);
    }
  }
  return {
    origin,
    limitLogin(req) {
      const addr = req.headers['cf-connecting-ip'];
      allow('login:' + (isIP(addr) ? addr : req.socket.remoteAddress), 12);
    },
    gate(req, res, path) {
      ok(req.headers.host === url.host, '地址无效', 403);
      const scheme = req.headers['x-forwarded-proto'];
      if (scheme === 'http' && ['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(308, { Location: origin + req.url });
        res.end();
        return false;
      }
      ok(scheme === 'https', '请通过 HTTPS 访问。', 403);
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      if (path.startsWith('/api/')) {
        const addr = req.headers['cf-connecting-ip'];
        const ip = isIP(addr) ? addr : req.socket.remoteAddress;
        // Shared networks need headroom for live polls. Limit costly writes separately.
        allow('api:' + ip, 2400);
        if (req.method === 'POST') {
          allow('post:' + ip, 240);
          if (
            [
              '/api/mini/guest',
              '/api/race/share',
              '/api/race/create',
              '/api/race/join',
              '/api/agent/v1/connect',
              '/api/confirm-device',
              '/api/pair',
              '/api/recover',
              '/api/recovery',
              '/api/friend',
            ].includes(path)
          )
            allow('identity:' + ip, 40);
          const clip =
            path === '/api/hall/clip' || path === '/api/mini/hall/clip';
          if (clip) allow('clip:' + ip, 24);
          ok(
            Number(req.headers['content-length'] || 0) <
              (clip ? 11186000 : 144000),
            '内容太长了',
            413,
          );
        }
        if (
          ['/api/boot', '/api/hall'].includes(path) &&
          req.method === 'GET' &&
          !req.headers.cookie?.includes('__Host-ypplayer=')
        )
          allow('visit:' + ip, 120);
      }
      return true;
    },
  };
}

export function recoveryCodes({ db, run, get, key, hash }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS recovery_codes(uid TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE)',
  );
  return {
    issue(uid) {
      const code = key();
      run(
        'INSERT OR REPLACE INTO recovery_codes(uid,digest) VALUES(?,?)',
        uid,
        hash(code),
      );
      return { code };
    },
    redeem(raw) {
      const code = String(raw).trim().toLowerCase();
      const record = get(
        'SELECT uid FROM recovery_codes WHERE digest=?',
        hash(code),
      );
      ok(record, '找回码无效或已使用。', 403);
      run('DELETE FROM recovery_codes WHERE uid=?', record.uid);
      run('UPDATE people SET token=NULL WHERE id=?', record.uid);
      return record.uid;
    },
  };
}
