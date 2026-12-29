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
        else
          reject(
            Object.assign(Error(r?.error || '无法打开房间，请稍后重试'), {
              status: res.statusCode,
            }),
          );
      },
      fail() {
        reject(Error('连接不到一拍，检查网络后重试。也可以复制网页地址。'));
      },
    }),
  );
}
let pending;
async function call(data, path = 'hall') {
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
  return post(path, data, ticket);
}
function chooseClip() {
  return new Promise((resolve, reject) =>
    wx.chooseMedia({
      count: 1,
      mediaType: ['video'],
      sourceType: ['album'],
      sizeType: ['compressed'],
      success({ tempFiles }) {
        const file = tempFiles[0];
        if (file.size > 8388608 || file.duration > 60)
          return reject(Error('请选 60 秒、8 MB 以内的视频'));
        wx.getFileSystemManager().readFile({
          filePath: file.tempFilePath,
          encoding: 'base64',
          success: (r) => resolve(r.data),
          fail: () => reject(Error('读取视频失败，请重选')),
        });
      },
      fail: (e) =>
        e.errMsg.includes('cancel')
          ? resolve(null)
          : reject(Error('无法选择视频，请检查相册授权')),
    }),
  );
}
function clipURL(data) {
  const filePath = wx.env.USER_DATA_PATH + '/yipai-reel-' + Date.now() + '.mp4';
  return new Promise((resolve, reject) =>
    wx.getFileSystemManager().writeFile({
      filePath,
      data,
      encoding: 'base64',
      success: () => resolve(filePath),
      fail: () => reject(Error('无法缓存短片，请检查储存空间')),
    }),
  );
}
function discardClip(filePath) {
  wx.getFileSystemManager().unlink({ filePath, fail() {} });
}
function clearClips() {
  const dir = wx.env.USER_DATA_PATH;
  wx.getFileSystemManager().readdir({
    dirPath: dir,
    success: ({ files }) =>
      files
        .filter((x) => /^yipai-reel-\d+\.mp4$/.test(x))
        .forEach((x) => discardClip(dir + '/' + x)),
  });
}
module.exports = {
  call,
  origin,
  web: false,
  chooseClip,
  clipURL,
  discardClip,
  clearClips,
  clip: (b) => call(b, 'hall/clip'),
};
