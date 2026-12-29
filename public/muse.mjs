const field = document.querySelector('input'),
  button = document.querySelector('button'),
  status = document.querySelector('output'),
  copy = document.querySelector('textarea');
const origin = location.origin;
const chat = document.querySelector('[value="chat"]');
const card = document.querySelector('[value="card"]');
(/iPhone|iPad|iPod/.test(navigator.userAgent) ? card : chat).checked = true;
chat.onchange = card.onchange = () => field.oninput();
document.querySelector('#endpoint').textContent = origin + '/api/mcp';
field.oninput = () => {
  status.textContent = '';
  copy.hidden = true;
  copy.value = '';
  button.textContent = field.value.trim() ? '复制接局指令' : '复制开局指令';
};
document.querySelector('form').onsubmit = async (e) => {
  e.preventDefault();
  const value = field.value.trim();
  const prefix = origin + '/mini.html#invite=';
  const code = (
    value.startsWith(prefix) ? value.slice(prefix.length) : value
  ).toUpperCase();
  if (value && !/^[A-F0-9]{12}$/.test(code)) {
    status.textContent = '请粘贴完整的一拍邀请链接或 12 位房间码。';
    field.focus();
    return;
  }
  const msg = chat.checked
    ? '请在当前私聊按 ' +
      origin +
      '/muse-play.md 的说明，用独立访客、MCP 和原生快速回复按钮' +
      (code ? '接一拍邀请 ' + code : '开一局别撞号') +
      '。等我点选才提交，不打开网页、不代玩、不转发。'
    : '请在当前私聊用 HTML 互动卡原样展示 ' +
      origin +
      '/muse-card.txt 的完整片段（直接读取文件内容）。' +
      (code
        ? '只把根节点 data-invite="" 改成 data-invite="' + code + '"。'
        : '保留空邀请。') +
      '不要代玩、预先提交或分享。';
  try {
    await navigator.clipboard.writeText(msg);
    status.textContent = '已复制，粘贴给自己的 Muse。';
  } catch {
    copy.hidden = false;
    copy.value = msg;
    copy.select();
    status.textContent = '请手动复制下方文字。';
  }
};
