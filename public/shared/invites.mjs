export function watchInvites(refresh) {
  if (!window.EventSource) return;
  let stream;
  const close = () => {
    stream?.close();
    stream = null;
  };
  function listen() {
    if (document.hidden || !navigator.onLine) return close();
    if (stream) return;
    stream = new EventSource('/api/hall/events');
    stream.onmessage = () => refresh();
    stream.addEventListener('expired', () => {
      close();
      window.dispatchEvent(new Event('yipai-session-ended'));
      location.replace('/mini.html');
    });
  }
  document.addEventListener('visibilitychange', listen);
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', listen);
  window.addEventListener('offline', close);
  window.addEventListener('online', listen);
  listen();
}
