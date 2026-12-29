import { randomInt } from 'node:crypto';
import { line, requireOK as ok } from '../public/shared/rules.mjs';

const lifetime = 365 * 86400000;
const duration = 5 * 60000;

// Store a coarse display label only. A device label is never proof of identity.
function label(ua) {
  for (const name of ['iPhone', 'iPad', 'Android', 'Windows', 'Mac', 'Linux'])
    if (ua?.includes(name)) {
      const browser = /Edg(iOS|A)?\//.test(ua)
        ? 'Edge'
        : /Firefox|FxiOS/.test(ua)
          ? 'Firefox'
          : /Chrome|CriOS/.test(ua)
            ? 'Chrome'
            : /Safari/.test(ua)
              ? 'Safari'
              : '';
      return browser ? name + ' · ' + browser : name;
    }
  return '浏览器';
}

export function playerSessions({
  db,
  get,
  all,
  run,
  key,
  hash,
  now,
  recovery,
  transaction,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS web_guests(
      uid TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS player_sessions(
      id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE,
      uid TEXT NOT NULL REFERENCES people(id), device TEXT NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_by_player ON player_sessions(uid);
    CREATE INDEX IF NOT EXISTS sessions_by_expiry ON player_sessions(expires);
    CREATE TABLE IF NOT EXISTS recovery_needed(
      uid TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE
    );
    CREATE TRIGGER IF NOT EXISTS clear_recovery_reminder AFTER INSERT ON recovery_codes
    BEGIN DELETE FROM recovery_needed WHERE uid=NEW.uid; END;
    CREATE TABLE IF NOT EXISTS backup_receipts(
      uid TEXT PRIMARY KEY REFERENCES recovery_codes(uid) ON DELETE CASCADE,
      receipt TEXT NOT NULL, saved INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS session_labels(
      session TEXT PRIMARY KEY REFERENCES player_sessions(id) ON DELETE CASCADE, label TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS device_logins(
      id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL,
      target TEXT UNIQUE NOT NULL REFERENCES player_sessions(id) ON DELETE CASCADE,
      source TEXT REFERENCES player_sessions(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS logins_by_source ON device_logins(source);
  `);
  const isGuest = (uid) => !!get('SELECT 1 FROM web_guests WHERE uid=?', uid);
  function cleanup() {
    run('DELETE FROM device_logins WHERE expires<=?', Number(now()));
    run('DELETE FROM player_sessions WHERE expires<=?', Number(now()));
  }
  function save(uid, digest, ua) {
    const id = key(),
      created = Number(now());
    run(
      'INSERT INTO player_sessions VALUES(?,?,?,?,?,?)',
      id,
      digest,
      uid,
      label(ua),
      created,
      created + lifetime,
    );
    return { id, uid };
  }
  function open(uid, ua) {
    const value = key();
    save(uid, hash(value), ua);
    return value;
  }
  function current(value, ua) {
    if (!value) return;
    const digest = hash(value);
    const session = get(
      'SELECT id,uid FROM player_sessions WHERE digest=? AND expires>?',
      digest,
      Number(now()),
    );
    if (session) return session;
    // Only migrate a legacy web cookie when presented. Mini tickets use a separate digest domain.
    const legacy = get('SELECT id FROM people WHERE token=?', digest);
    if (!legacy) return;
    return transaction(() => {
      const migrated = save(legacy.id, digest, ua);
      run('UPDATE people SET token=NULL WHERE id=?', legacy.id);
      return migrated;
    });
  }
  function recover(raw, previous, ua) {
    const uid = recovery.redeem(raw);
    run('INSERT OR IGNORE INTO recovery_needed VALUES(?)', uid);
    run('DELETE FROM player_sessions WHERE uid=? OR id=?', uid, previous.id);
    return open(uid, ua);
  }
  function devices({ id, uid }) {
    return {
      playerName: get('SELECT name FROM people WHERE id=?', uid).name,
      devices: all(
        'SELECT id,device,created,label FROM player_sessions LEFT JOIN session_labels ON session=id WHERE uid=? AND expires>? ORDER BY id=? DESC,created DESC',
        uid,
        Number(now()),
        id,
      ).map((row) => ({ ...row, current: row.id === id })),
      pending: all(
        `SELECT d.id,t.device FROM device_logins d
        JOIN player_sessions s ON s.id=d.source JOIN player_sessions t ON t.id=d.target
        WHERE s.uid=? AND s.expires>? AND t.expires>? AND d.expires>?`,
        uid,
        Number(now()),
        Number(now()),
        Number(now()),
      ),
      needsBackup: needsBackup(uid),
      pendingBackup: !!get(
        'SELECT 1 FROM backup_receipts WHERE uid=? AND saved=0',
        uid,
      ),
      backedUp:
        !needsBackup(uid) &&
        !!get('SELECT 1 FROM recovery_codes WHERE uid=?', uid),
    };
  }
  // All transitions run inside BEGIN IMMEDIATE. The short number authorizes a
  // pending browser, never a bearer login. Both sessions must still be valid.
  function invoke(session, b, ua) {
    const { id, uid } = session;
    const time = Number(now());
    ok(b.player === uid, '登录身份已变化，请刷新页面。', 409);
    switch (b.op) {
      case 'register': {
        // Adopt this browser's existing player, never a caller-supplied ID.
        // A retry or a second tab must not rename an already claimed identity.
        if (isGuest(uid)) {
          run('UPDATE people SET name=? WHERE id=?', line(b.name, 12), uid);
          run('DELETE FROM web_guests WHERE uid=?', uid);
        }
        return get('SELECT name FROM people WHERE id=?', uid);
      }
      case 'devices':
        return devices(session);
      case 'rename-device': {
        ok(
          typeof b.id === 'string' &&
            get(
              'SELECT 1 FROM player_sessions WHERE uid=? AND id=? AND expires>?',
              uid,
              b.id,
              time,
            ),
          '设备已退出，请刷新',
          404,
        );
        run(
          'INSERT INTO session_labels(session,label) VALUES(?,?) ON CONFLICT(session) DO UPDATE SET label=excluded.label',
          b.id,
          line(b.name, 16),
        );
        return devices(session);
      }
      case 'backup': {
        // Only an explicit acknowledgement of this generation clears the
        // reminder. A lost response leaves the last device signed in.
        const issued = recovery.issue(uid);
        const receipt = key();
        run(
          'INSERT INTO backup_receipts(uid,receipt) VALUES(?,?)',
          uid,
          receipt,
        );
        return { ...issued, receipt };
      }
      case 'saved-backup': {
        ok(
          typeof b.receipt === 'string' &&
            get(
              'SELECT 1 FROM backup_receipts WHERE uid=? AND receipt=?',
              uid,
              b.receipt,
            ),
          '找回码已更新，请使用最新保存的那一份。',
          409,
        );
        run('UPDATE backup_receipts SET saved=1 WHERE uid=?', uid);
        return devices(session);
      }
      case 'recover':
        return { cookie: recover(b.code, session, ua) };
      case 'request': {
        cleanup();
        run('DELETE FROM device_logins WHERE target=?', id);
        let code;
        do {
          code = String(randomInt(100000000)).padStart(8, '0');
        } while (get('SELECT 1 FROM device_logins WHERE digest=?', hash(code)));
        const request = key();
        run(
          'INSERT INTO device_logins VALUES(?,?,?,?,NULL)',
          request,
          hash(code),
          time + duration,
          id,
        );
        return { request, code };
      }
      case 'cancel':
        ok(typeof b.request === 'string', '请重新获取登录码。');
        run('DELETE FROM device_logins WHERE target=? AND id=?', id, b.request);
        return {};
      case 'approve': {
        const code = String(b.code || '').replace(/\s/g, '');
        ok(/^\d{8}$/.test(code), '请输入新设备上的 8 位登录码。');
        const changed = run(
          `UPDATE device_logins SET source=?
          WHERE digest=? AND expires>? AND source IS NULL AND target IN
            (SELECT id FROM player_sessions WHERE expires>? AND uid<>?)`,
          id,
          hash(code),
          time,
          time,
          uid,
        );
        ok(changed.changes === 1, '登录码无效、已使用或属于当前账号。', 403);
        return {
          approval: get(
            'SELECT id FROM device_logins WHERE digest=?',
            hash(code),
          ).id,
        };
      }
      case 'status':
      case 'login': {
        ok(typeof b.request === 'string', '请重新获取登录码。');
        const row = get(
          `SELECT s.uid,p.name FROM device_logins d
          LEFT JOIN player_sessions s ON s.id=d.source AND s.expires>?
          LEFT JOIN people p ON p.id=s.uid
          WHERE d.target=? AND d.id=? AND d.expires>? AND (d.source IS NULL OR s.uid IS NOT NULL)`,
          time,
          id,
          b.request,
          time,
        );
        ok(row, '登录请求已失效，请重新获取登录码。', 410);
        if (b.op === 'status') return { name: row.name };
        ok(row.uid, '请先在原设备上确认。', 403);
        // Deleting the receiving session consumes the request and any outstanding grants.
        run('DELETE FROM player_sessions WHERE id=?', id);
        return { cookie: open(row.uid, ua) };
      }
      case 'withdraw': {
        ok(typeof b.id === 'string', '请选择设备。');
        const request = run(
          'DELETE FROM device_logins WHERE id=? AND expires>? AND source IN (SELECT id FROM player_sessions WHERE uid=?)',
          b.id,
          time,
          uid,
        );
        return { ...devices(session), withdrawn: request.changes > 0 };
      }
      case 'revoke':
        ok(typeof b.id === 'string' && b.id !== id, '请使用退出本设备。');
        run('DELETE FROM player_sessions WHERE id=? AND uid=?', b.id, uid);
        return devices(session);
      case 'logout': {
        const state = devices(session);
        ok(
          state.devices.length > 1 || state.backedUp,
          '请先保存找回码或登录另一台设备。',
        );
        run('DELETE FROM player_sessions WHERE id=?', id);
        return { cookie: '' };
      }
      default:
        ok(false, '未知的登录操作。', 404);
    }
  }
  const needsBackup = (uid) =>
    !!get(
      'SELECT 1 FROM recovery_needed WHERE uid=? UNION ALL SELECT 1 FROM backup_receipts WHERE uid=? AND saved=0',
      uid,
      uid,
    );
  return { open, current, recover, invoke, cleanup, isGuest, needsBackup };
}
