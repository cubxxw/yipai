export const $ = (s) => document.querySelector(s);
export const app = $('#app'),
  modal = $('#popup');
export const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  );
const icons = {
  search: '<circle cx="10" cy="10" r="7.5"/><path d="m16 16 5.5 5.5"/>',
  add: '<path d="M12 4v16M4 12h16"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  back: '<path d="M21 12H4m7-7-7 7 7 7"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  start: '<path d="M6 3.8v16.4L20 12Z" fill="currentColor"/>',
  star: '<path d="M9 2Q9 10 1 12Q9 13 9 21Q10 13 17 12Q10 10 9 2M19 12q0 5-4 6 4 1 4 5 0-4 4-5-4-1-4-6" stroke-width="1" fill="currentColor"/>',
  community:
    '<path d="M4 17c-3-7 4-9 5-14 6 3 4 8 7 9q2-2 1-5c7 8 2 14-3 15 1-4 0-5-2-7q-4 4-2 7-4 0-6-5Z" fill="currentColor"/>',
  heart:
    '<path d="M12 21S2 15 2 8.7C2 2.8 9 1 12 6c3-5 10-3.2 10 2.7C22 15 12 21 12 21Z"/>',
  share: '<path d="M12 15V2m-5 5 5-5 5 5M5 10H3v11h18V10h-2"/>',
  edit: '<path d="m15 5 4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1z"/>',
  group:
    '<circle cx="9" cy="8" r="4"/><path d="M1.5 21v-2a7.5 5 0 1 1 15 0v2M16 4q7 3 0 8m2 2q5 1 4 7"/>',
  swap: '<path d="m3 7 4-4M3 7l4 4M3 7h17m1 10-4-4m4 4-4 4m4-4H4"/>',
  check: '<path d="m3 13 6 6L21 5"/>',
  eye: '<path d="M1 12q11-17 22 0-11 17-22 0Z"/><circle cx="12" cy="12" r="3"/>',
  send: '<path d="m2 10 20-8-8 20-4-8ZM10 14 22 2"/>',
  copy: '<rect x="7" y="7" width="14" height="14" rx="3"/><path d="M15 4Q15 2 12 2H5Q2 2 2 5v9q0 2 2 2"/>',
  menu: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  user: '<circle cx="12" cy="7" r="5"/><path d="M3 22q0-8 9-8t9 8z"/>',
};
export const ic = (n, cls = '') =>
  '<svg aria-hidden="true" class="icon ' +
  cls +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
  (icons[n] || '') +
  '</svg>';
export const img = (k) => 'art/' + k + '.webp';
export const avatars = ['cat', '1-1', '4-1', '0-1', '0-0', 'clock', 'fire'];
export const avatar = (person, c = '') =>
  '<img class="avatar ' +
  c +
  '" src="' +
  img(avatars[person.avatar] || 'cat') +
  '" alt="">';
export const b = (action, label, cls = 'primary', title = '') =>
  '<button type="button" data-a="' +
  esc(action) +
  '" class="' +
  cls +
  '" ' +
  (title ? 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' : '') +
  '>' +
  label +
  '</button>';
export const link = (href, html, cls = '') =>
  '<a href="#/' + esc(href) + '" class="' + cls + '">' + html + '</a>';
export const title = (t, action = '') =>
  '<div class="row between"><h1>' + esc(t) + '</h1>' + action + '</div>';
export const id = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) =>
    x.toString(16).padStart(2, '0'),
  ).join('');
let tid;
export function toast(s) {
  if (modal.open && $('#status')) {
    $('#status').textContent = s;
    return;
  }
  $('#toast').textContent = s;
  $('#toast').hidden = false;
  clearTimeout(tid);
  tid = setTimeout(() => ($('#toast').hidden = true), 3200);
}
export function panel(t, html) {
  $('#panel').innerHTML =
    '<div class="row between"><h2 id="dialog-title">' +
    esc(t) +
    '</h2>' +
    b('close', ic('close'), 'iconBtn', '关闭') +
    '</div>' +
    html +
    '<p id="status" role="status"></p>';
  modal.setAttribute('aria-labelledby', 'dialog-title');
  if (!modal.open) modal.showModal();
  else modal.querySelector('button')?.focus({ preventScroll: true });
  modal.scrollTop = 0;
}
export const close = () => {
  if (modal.open) modal.close();
  $('#panel').replaceChildren();
};
modal.onclose = () => {
  if (!modal.open) $('#panel').replaceChildren();
};
modal.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab') return;
  const items = [
    ...modal.querySelectorAll(
      'button:not(:disabled),input:not(:disabled),a[href],select,textarea,summary,[tabindex="0"]',
    ),
  ].filter((n) => n.getClientRects().length);
  if (!items.length) return;
  const current = items.indexOf(document.activeElement);
  if (
    current < 0 ||
    (event.shiftKey ? current === 0 : current === items.length - 1)
  ) {
    event.preventDefault();
    items[event.shiftKey ? items.length - 1 : 0].focus();
  }
});
modal.onclick = (e) => {
  if (e.target === modal) close();
};
export function go(p) {
  location.hash = '/' + p;
}
let player;
export async function request(path, data, headers) {
  headers = { ...headers, ...(player ? { 'X-Yipai-Player': player } : {}) };
  const r = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        }
      : { cache: 'no-store', headers },
  );
  if (r.headers.get('X-Yipai-Session') === 'changed') {
    window.dispatchEvent(new Event('yipai-session-ended'));
    location.reload();
  }
  const out = await r.json();
  if (path === 'boot' && r.ok) player = out.me.id;
  if (path === 'recover' && r.ok) player = null;
  if (!r.ok)
    throw Object.assign(Error(out.error || '没能连接一拍。'), {
      status: r.status,
    });
  return out;
}
export async function copy(s) {
  try {
    await navigator.clipboard.writeText(s);
  } catch {
    const box = document.createElement('textarea');
    box.value = s;
    box.style = 'position:fixed;top:0;left:-9999px';
    (modal.open ? $('#panel') : document.body).append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    if (!done) {
      panel(
        '长按复制',
        '<textarea rows="5" readonly>' + esc(s) + '</textarea>',
      );
      return;
    }
  }
  toast('已复制');
}
