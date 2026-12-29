// Only included in the browser build. The session secret stays in the HttpOnly
// cookie. Neither the login number nor a recovery code belongs in a URL.
function restartHall(fragment = '') {
  appPage.dirty = false;
  history.replaceState(null, '', location.pathname + fragment);
  location.reload();
}
function accountRequest(op, data = {}) {
  return rpc({ op, player: session, ...data }, '/api/account');
}
const accountPage = {
  async registerPlayer() {
    if (this.data.busy || !this.data.guest || !this.data.accountEnabled) return;
    const name = this.fields.nickname ?? this.data.me.name;
    if (!name) return this.message('请填写昵称');
    const id = ++this.requestId;
    this.setData({ busy: true, error: '' });
    try {
      const player = await accountRequest('register', { name });
      if (this.requestId !== id) return;
      this.setData({
        me: { ...this.data.me, name: player.name },
        initialName: [...player.name][0],
        busy: false,
        guest: false,
      });
      this.backTo = [];
      this.open('welcome', false);
    } catch (e) {
      if (this.requestId === id) {
        this.setData({ busy: false });
        this.message(e.message);
      }
    }
  },
  offerRecovery() {
    this.setData({ justRecovered: false });
    this.confirm(
      '账号已找回',
      '旧码已失效。请保存新码，也可稍后在「我的」补办。',
      () => this.openAccount('backup'),
    );
  },
  restoreHere() {
    this.open('account');
    this.returnAfterLogin = this.pinHint ? '#connect&resume' : '';
    this.setData({ accountState: { mode: 'restore' }, loginError: '' });
  },
  loginHere() {
    return this.openAccount('request');
  },
  openAccount(op = 'devices') {
    if (this.data.busy) return;
    // Return to a public preview after switching players. No code is copied
    // from the sign-in form or stored outside the current page.
    this.returnAfterLogin = ['preview', 'contact'].includes(this.data.screen)
      ? location.hash
      : this.pinHint
        ? '#connect&resume'
        : this.data.screen === 'agent'
          ? '#connect'
          : '';
    this.open('account');
    this.setData({ accountState: null, loginError: '' });
    return this.deviceAction(op);
  },
  accountBack() {
    const { accountState: s, busy } = this.data;
    if (busy) return;
    if (s?.request) return this.deviceAction('cancel', { request: s.request });
    if (s?.mode === 'restore' && this.backTo.at(-1) === 'register')
      return this.exitAccount();
    if (s?.mode && s.mode !== 'devices') return this.deviceAction('devices');
    this.exitAccount();
  },
  exitAccount() {
    const prev = this.backTo.pop() || 'home';
    if (prev === 'home') this.home();
    else {
      this.open(prev, false);
    }
    this.setData({ accountState: null, loginError: '' });
  },
  chooseDevice(e) {
    if (this.data.busy) return;
    const { action, id } = e.currentTarget.dataset;
    const name = this.data.me.name;
    const state = this.data.accountState;
    const run = (op, extra) => this.deviceAction(op, extra);
    const warn =
      '当前身份「' +
      name +
      '」的记录不会合并。要保留访问权限，请先保存找回码或登录另一台设备。';
    switch (action) {
      case 'editName': {
        const device = state?.devices?.find((d) => d.id === id);
        if (!device) return;
        this.fields = { deviceName: device.label || '' };
        return this.setData({
          accountState: { ...device, mode: 'editName' },
          loginError: '',
        });
      }
      case 'rename':
        if (!this.fields.deviceName) return this.message('请填写设备名');
        return run('rename-device', {
          id: state.id,
          name: this.fields.deviceName,
        });
      case 'add':
      case 'restore':
        this.fields = {};
        this.dirty = false;
        return this.setData({ accountState: { mode: action }, loginError: '' });
      case 'approve': {
        const code = this.fields.login?.replace(/\s/g, '');
        if (!/^\d{8}$/.test(code || ''))
          return this.message('请输入 8 位登录码');
        return this.confirm(
          '允许新设备登录「' + name + '」？',
          '只确认你手中新设备显示的号码。对方将能查看并修改全部一拍数据，也能管理登录设备。',
          () => run('approve', { code }),
        );
      }
      case 'recover':
        if (!this.fields.backup) return this.message('请先填写找回码');
        return this.confirm('使用找回码并退出原设备？', warn, () =>
          run('recover', { code: this.fields.backup }),
        );
      case 'backup':
        return this.confirm(
          '生成一次性找回码？',
          '原找回码会立即失效。请将新码存入密码管理器，不要发给任何人或 Agent。',
          () => {
            if (this.data.screen === 'welcome') {
              this.open('account');
              this.setData({ accountState: null });
            }
            return run('backup');
          },
        );
      case 'devices':
        if (state?.mode === 'backup')
          return run('saved-backup', { receipt: state.receipt });
        return run('devices');
      case 'copyBackup':
        return wx.setClipboardData({
          data: state.code,
          success: () => this.message('已复制，请妥善保存'),
          fail: () => this.message('请手动选择并复制找回码'),
        });
      case 'login':
        return run('login', { request: state.request });
      case 'logout':
        if (!state.backedUp && state.devices.length === 1)
          return this.confirm(
            '请先保存找回码',
            '只有本设备已登录。直接退出会失去访问权限。现在生成一次性找回码并保存在密码管理器里？',
            () => run('backup'),
          );
        return this.confirm(
          '退出本设备？',
          '下次登录需要另一台设备确认或使用找回码。',
          () => run('logout'),
        );
      case 'withdraw':
        return run('withdraw', { id });
      case 'revoke': {
        const device = state?.devices?.find((d) => d.id === id && !d.current);
        if (!device) return;
        return this.confirm(
          '让「' + device.displayName + '」退出？',
          device.date + ' 登录。退出后，这台设备需要重新登录才能访问你的记录。',
          () => run('revoke', { id }),
        );
      }
      case 'request':
        return run(action);
    }
  },
  async deviceAction(op, data, background = false) {
    if (this.data.busy) return;
    const id = background ? this.requestId : ++this.requestId;
    const previous = this.data.accountState;
    if (!background) this.setData({ busy: true, loginError: '' });
    try {
      const r = await accountRequest(op, data);
      if (
        id !== this.requestId ||
        (background && (this.decision || previous !== this.data.accountState))
      )
        return;
      const checkingApproval = background && previous?.mode === 'approve';
      if (
        checkingApproval &&
        r.pending.some((item) => item.id === previous.approval)
      )
        return;
      if (op === 'logout') return restartHall();
      if (op === 'recover') {
        try {
          sessionStorage.setItem('yp-recovered', 'yes');
        } catch {
          /* No credential is stored. */
        }
      }
      if (['login', 'recover'].includes(op))
        return restartHall(this.returnAfterLogin);
      if (!background) {
        this.fields = {};
        this.dirty = false;
        this.setData({ busy: false });
      }
      if (op === 'saved-backup' && this.backTo.at(-1) === 'welcome') {
        this.setData({
          recoverySaved: true,
          needsBackup: false,
          accountState: null,
        });
        return this.exitAccount();
      }
      if (op === 'cancel')
        return this.backTo.at(-1) === 'register'
          ? this.exitAccount()
          : this.deviceAction('devices');
      if (r.devices) {
        const groups = new Map();
        for (const device of r.devices) {
          const matches = groups.get(device.device) || [];
          matches.push(device);
          groups.set(device.device, matches);
        }
        // Order by stable login identity so the same device has the same
        // ordinal regardless of which device is looking at the list.
        for (const group of groups.values())
          group
            .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))
            .forEach((d, i) => {
              const number = group.length > 1 ? ' ' + (i + 1) : '';
              d.displayName = d.label || d.device + number;
            });
        r.devices.forEach((d) => {
          d.date = new Date(d.created).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
        });
      }
      if (
        background &&
        JSON.stringify({ mode: 'devices', ...r }) ===
          JSON.stringify(this.data.accountState)
      )
        return;
      if (op === 'request') r.code = r.code.slice(0, 4) + ' ' + r.code.slice(4);
      this.setData({
        ...(op === 'backup'
          ? { recoverySaved: false, justRecovered: false, needsBackup: true }
          : {}),
        ...(r.devices
          ? {
              needsBackup: r.needsBackup,
              me: { ...this.data.me, name: r.playerName },
              initialName: [...r.playerName][0],
            }
          : {}),
        accountState: { mode: r.devices ? 'devices' : op, ...r },
      });
      if (checkingApproval || (op === 'withdraw' && !r.withdrawn))
        this.message('请求已结束。已登录的设备可以在这里移除。');
      if (!background || checkingApproval) wx.pageScrollTo({ scrollTop: 0 });
    } catch (e) {
      if (!background && id === this.requestId)
        this.setData({ busy: false, loginError: e.message });
    } finally {
      if (!background) this.schedule();
    }
  },
  async pollLogin() {
    const s = this.data.accountState;
    if (s?.mode === 'devices' || s?.mode === 'approve')
      return this.deviceAction('devices', {}, true);
    if (!s?.request || s.expired) return;
    const id = this.requestId;
    try {
      const { name } = await accountRequest('status', { request: s.request });
      if (id !== this.requestId) return;
      if (name !== s.name || this.data.loginError)
        this.setData({ loginError: '', accountState: { ...s, name } });
    } catch (e) {
      if (id === this.requestId)
        this.setData({
          loginError: e.message,
          accountState: { ...s, expired: e.status === 410 },
        });
    }
  },
};
