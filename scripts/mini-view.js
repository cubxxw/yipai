// Offline visual check only. Render wcc's real view tree and reuse the Page JS.
// No wx.login, sharing or health permissions are emulated in this viewer.
var appPage;
window.App = () => {};
window.wx = {
  getMenuButtonBoundingClientRect: () => ({ height: 32, top: 52 }),
  getWindowInfo: () => ({ statusBarHeight: 44 }),
  getAccountInfoSync: () => ({ miniProgram: { appId: 'touristappid' } }),
  hideShareMenu: () => {},
  showShareMenu: () => {},
};
const viewTree = $gwx('./pages/week/index.wxml');
function makeNode(x) {
  if (typeof x !== 'object') return document.createTextNode(String(x));
  const node = document.createElement(x.tag);
  for (const [k, v] of Object.entries(x.attr || {})) {
    if (k === 'src') {
      if (!images[v]) throw Error('Missing asset ' + v);
      node.style.backgroundImage = 'url("' + images[v] + '")';
    } else if (k === 'bindtap') {
      const run = () => {
        if (!node.hasAttribute('disabled')) appPage[v]({ currentTarget: node });
      };
      node.setAttribute('role', 'button');
      node.tabIndex = 0;
      node.onclick = run;
      node.onkeydown = (e) => {
        if (['Enter', ' '].includes(e.key)) {
          e.preventDefault();
          run();
        }
      };
    } else if (v !== false && v !== undefined) node.setAttribute(k, v);
  }
  for (const child of x.children || []) node.appendChild(makeNode(child));
  return node;
}
window.Page = (page) => {
  appPage = page;
  page.setData = (patch) => {
    Object.assign(page.data, patch);
    const tree = viewTree(page.data);
    if (!tree.children.length) throw Error('empty template');
    document.querySelector('main').replaceChildren(makeNode(tree));
  };
};
