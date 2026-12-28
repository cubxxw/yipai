// A guest is local to this installation. It never doubles as a WeRun login.
const origin = 'https://yipai.roamorrow.com';
const storage = 'yipai.guest.v1';
function post(path, data, ticket) {
  return new Promise((resolve, reject) =>
    wx.request({
      url: origin + '/api/mini/' + path,
      method: 'POST',
      data,
      header: {
        'Content-Type': 'application/json',
        ...(ticket ? { Authorization: 'Bearer ' + ticket } : {}),
      },
      success(res) {
        const r = res.data;
        if (res.statusCode === 200 && r && typeof r === 'object') resolve(r);
        else reject(Error(r?.error || '无法打开房间，请稍后重试'));
      },
      fail() {
        reject(Error('连接不到一拍，检查网络后重试。也可以复制网页地址。'));
      },
    }),
  );
}
let pending;
async function call(data) {
  if (
    require('../config').hallAppId !== wx.getAccountInfoSync().miniProgram.appId
  ) {
    const invite =
      data.op === 'preview' && /^[A-F0-9]{12}$/.test(data.code || '')
        ? '?invite=' + data.code
        : '';
    await new Promise((resolve, reject) =>
      wx.redirectTo({
        url: '/pages/table/index' + invite,
        success: resolve,
        fail: () => reject(Error('请重新进入一拍')),
      }),
    );
    throw Error('已转到同屏玩');
  }
  let ticket = wx.getStorageSync(storage);
  if (!ticket) {
    if (!pending)
      pending = post('guest', {})
        .then(({ ticket }) => {
          wx.setStorageSync(storage, ticket);
          return ticket;
        })
        .finally(() => {
          pending = null;
        });
    ticket = await pending;
  }
  return post('hall', data, ticket);
}
module.exports = { call, origin, web: false };
