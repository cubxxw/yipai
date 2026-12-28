const { liveAppId, endpoint } = require('../config');
const isTourist = () =>
  !liveAppId || liveAppId !== wx.getAccountInfoSync().miniProgram.appId;
function invoke(method, opts) {
  return new Promise((resolve, reject) =>
    wx[method]({ ...opts, success: resolve, fail: reject }),
  );
}
async function call(action, args) {
  const data = { action, ...args };
  const read = ['sync', 'join', 'vote'].includes(action);
  if (read && wx.requirePrivacyAuthorize) {
    try {
      await invoke('requirePrivacyAuthorize');
    } catch {
      throw Error('暂未同意隐私指引。可以先看示例。');
    }
  }
  try {
    data.code = (await invoke('login')).code;
  } catch {
    throw Error('微信登录失败，请稍后重试。');
  }
  if (read) {
    try {
      const info = await invoke('getWeRunData');
      data.encryptedData = info.encryptedData;
      data.iv = info.iv;
    } catch {
      const error = Error('请先开启微信运动，并允许一拍读取步数。');
      error.settings = true;
      throw error;
    }
  }
  let r;
  try {
    r = await invoke('request', {
      url: endpoint,
      header: { 'content-type': 'application/json' },
      method: 'POST',
      data,
      timeout: 14000,
    });
  } catch {
    throw Error('没有连上一拍，请检查网络后重试。');
  }
  if (r.statusCode !== 200 || !r.data || typeof r.data !== 'object') {
    const e = Error((r.data && r.data.error) || '一拍服务暂时不可用。');
    e.closed = [409, 410].includes(r.statusCode);
    throw e;
  }
  return r.data;
}
module.exports = { isTourist, call, invoke };
