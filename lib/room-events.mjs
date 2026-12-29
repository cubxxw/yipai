// A signal only. Clients fetch the inbox through the regular authenticated
// route. Slow, hidden or disconnected pages retain the polling fallback.
export function roomEvents(valid) {
  const listeners = new Map();
  function listen(res, session) {
    const { uid, id } = session;
    const peers = listeners.get(uid) || new Map();
    if (peers.size >= 6 || (!listeners.has(uid) && listeners.size >= 1024)) {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    peers.set(res, id);
    listeners.set(uid, peers);
    res.write('retry: 5000\n: connected\n\n');
    res.once('close', () => {
      peers.delete(res);
      if (!peers.size) listeners.delete(uid);
    });
  }
  const ping = setInterval(() => {
    for (const peers of listeners.values())
      for (const [res, id] of peers) {
        if (!valid(id) || res.writableNeedDrain) res.end();
        else res.write(': alive\n\n');
      }
  }, 25000);
  ping.unref();
  return {
    listen,
    notify(uid) {
      if (!listeners.has(uid)) return;
      // Do not read data or publish inside the transaction creating the invite.
      setImmediate(() => {
        for (const [res, id] of listeners.get(uid) || []) {
          if (res.writableNeedDrain) res.end();
          else if (!valid(id)) res.end('event: expired\ndata: reload\n\n');
          else res.write('data: refresh\n\n');
        }
      });
    },
    close() {
      clearInterval(ping);
      for (const peers of listeners.values())
        for (const res of peers.keys()) res.end();
      listeners.clear();
    },
  };
}
