const { day, monday, span } = require('../../utils/week');
const { pageView } = require('../../utils/presentation');
const { demo, replay } = require('../../utils/demo');
const api = require('../../utils/transport');
const memo = 'yipai.walking.enabled';
const fresh = () => ({ week: monday(day(Date.now())) - 7, pairs: [] });
Page({
  data: {
    mode: 'welcome',
    nav: 48,
    top: 40,
    busy: false,
    error: '',
    settings: false,
    example: false,
    tourist: false,
  },
  onLoad(query) {
    const box = wx.getMenuButtonBoundingClientRect();
    const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    const top = win.statusBarHeight || 22;
    const nav = box.height
      ? Math.max(40, 2 * (box.top - top) + box.height)
      : 44;
    const tourist = api.isTourist();
    this.db = fresh();
    if (tourist) this.db.week = demo().week;
    this.setData({ top, nav, tourist, period: span(this.db.week) });
    wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
    this.first = true;
    return this.route(query || {});
  },
  onShow() {
    if (this.first) {
      this.first = false;
      return;
    }
    const entry = wx.getEnterOptionsSync && wx.getEnterOptionsSync();
    const incoming = entry && entry.query && entry.query.invite;
    if (incoming && incoming !== this.token && !this.data.busy)
      return this.route(entry.query);
    if (this.data.example || this.data.busy || this.card || this.data.error)
      return;
    if (this.data.mode === 'welcome' && !this.data.tourist) {
      this.db = fresh();
      this.paint('welcome');
    }
    if (!this.data.tourist && wx.getStorageSync(memo))
      return this.refresh(false);
  },
  route(q) {
    this.token = q.invite || '';
    this.card = null;
    if (this.data.tourist) {
      if (q.demo === 'invite' || q.invite) this.exampleInvite();
      return;
    }
    if (this.token) {
      if (this.data.example) {
        this.restore = null;
        this.db = fresh();
        this.setData({ example: false });
        this.paint('welcome');
      }
      return this.work(async () => {
        const card = await api.call('peek', { token: this.token });
        if (card.self || card.existing) {
          this.db = await api.call('home');
          this.paint(card.existing ? 'pair' : 'mine', card.existing);
        } else {
          this.card = card;
          this.paint('invite');
        }
      });
    }
    if (wx.getStorageSync(memo)) return this.refresh(true);
  },
  async work(fn) {
    if (this.data.busy) return;
    this.setData({ busy: true, error: '', settings: false, closed: false });
    try {
      await fn();
    } catch (e) {
      this.setData({
        error: e.message || '请稍后重试。',
        settings: !!e.settings,
        closed: !!e.closed,
      });
    } finally {
      this.setData({ busy: false });
    }
  },
  paint(mode, id, index) {
    this.id = id;
    const v = pageView(this.db, mode, id, index, this.card);
    if (mode === 'pair' && !v.pair) return this.paint('history');
    this.setData({
      ...v,
      agent: this.db.agent || null,
      error: '',
      settings: false,
      closed: false,
    });
    const share = mode === 'mine' && v.canShare && !this.data.example;
    if (!!share !== !!this.sharing) {
      this.sharing = !!share;
      if (share) wx.showShareMenu({ menus: ['shareAppMessage'] });
      else wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
    }
  },
  async refresh(first) {
    return this.work(async () => {
      const mode = this.data.mode;
      const s = await api.call('sync');
      this.db = s;
      const live = s.pairs.find((p) => p.start > s.week);
      const asked = s.pairs.find(
        (p) => p.start === s.week && p.asked && !p.vote,
      );
      const recent = s.pairs.find((p) => p.start === s.week);
      const target = live || asked || recent;
      if (!first && mode !== 'welcome') this.paint(mode, this.id);
      else if (target) this.paint('pair', target.id);
      else this.paint('mine');
    });
  },
  showSample() {
    if (this.data.busy) return;
    this.restore = {
      db: this.db,
      card: this.card,
      mode: this.data.mode,
      id: this.id,
    };
    this.db = demo();
    this.card = null;
    this.setData({ example: true });
    this.paint('pair', 'sample');
  },
  exampleInvite() {
    this.db = demo();
    this.card = { peer: '阿夏', start: this.db.week };
    this.setData({ example: true });
    this.paint('invite');
  },
  exitSample() {
    const back = this.restore;
    this.restore = null;
    this.db = back ? back.db : fresh();
    if (this.data.tourist) this.db.week = demo().week;
    this.card = back ? back.card : null;
    this.setData({ example: false });
    this.paint(back ? back.mode : 'welcome', back && back.id);
  },
  primary() {
    if (this.data.busy) return;
    const { mode, example, tourist, pair } = this.data;
    if (mode === 'welcome') {
      if (tourist) {
        this.db = demo();
        this.setData({ example: true });
        return this.paint('mine');
      }
      return this.work(async () => {
        this.db = await api.call('sync');
        wx.setStorageSync(memo, true);
        this.paint('mine');
      });
    }
    if (mode === 'mine') {
      if (example) return this.exampleInvite();
      if (this.db.slots === 0) return this.history();
      if (!this.db.values) return this.refresh(false);
      return this.update('enable', 'mine');
    }
    if (mode === 'invite') {
      if (example) {
        this.card = null;
        this.paint('pair', 'sample');
        return;
      }
      return this.work(async () => {
        this.db = await api.call('join', { token: this.token });
        wx.setStorageSync(memo, true);
        this.card = null;
        this.paint('pair', this.db.focus);
      });
    }
    if (mode === 'pair') {
      if (pair.live) return example ? this.history() : this.refresh(false);
      if (!pair.latest) return this.mine();
      if (pair.vote && pair.asked) {
        const next = this.db.pairs.find(
          (p) => p.id === this.db.pairs.find((x) => x.id === this.id).next,
        );
        return next ? this.paint('pair', next.id) : this.history();
      }
      if (pair.vote) return this.history();
      if (example) {
        replay(this.db);
        return this.paint('pair', 'live');
      }
      return this.update('vote', 'pair');
    }
  },
  update(action, mode) {
    return this.work(async () => {
      this.db = await api.call(action, { id: this.id });
      this.paint(mode, this.db.focus || this.id);
    });
  },
  history() {
    if (!this.data.busy) {
      this.card = null;
      this.paint('history');
    }
  },
  mine() {
    if (!this.data.busy) {
      this.card = null;
      this.paint('mine');
    }
  },
  manage() {
    if (!this.data.busy) this.paint('manage');
  },
  openPair(e) {
    if (!this.data.busy) this.paint('pair', e.currentTarget.dataset.id);
  },
  pick(e) {
    if (!this.data.busy)
      this.paint(
        this.data.mode,
        this.id,
        Number(e.currentTarget.dataset.index),
      );
  },
  cancel() {
    return this.update('cancel', 'pair');
  },
  revoke() {
    return this.update('revoke', 'manage');
  },
  issue() {
    return this.work(async () => {
      const answer = await api.invoke('showModal', {
        title: '让个人 Agent 读取比分？',
        content:
          '一次性连接码复制到剪贴板，10 分钟内交给自己的 Agent。它能读上周和本周的比分、对手代号和昨日胜负，到下周一结束。替换现有授权。',
        confirmText: '复制指令',
      });
      if (!answer.confirm) return;
      const { grant } = await api.call('issue');
      this.db.agent = 'pending';
      this.paint('manage');
      await api.invoke('setClipboardData', {
        data:
          '请连接一拍微信步数赛。一次性连接码 ' +
          grant +
          ' 。按 ' +
          require('../../config').endpoint.replace(
            '/api/wechat/week',
            '/SKILL.md',
          ) +
          ' 中的「微信步数赛」用安全存储保存授权，每天向我汇报昨天谁赢和当前比分。不要把码、令牌或战报发给别人。',
      });
    });
  },
  disconnect() {
    return this.update('disconnect', 'manage');
  },
  erase() {
    return this.work(async () => {
      const answer = await api.invoke('showModal', {
        title: '删除微信比赛数据？',
        content: '你的步数、邀请和双方对局都会删除，无法恢复。',
        confirmText: '删除',
        confirmColor: '#ce403a',
      });
      if (!answer.confirm) return;
      await api.call('erase');
      wx.removeStorageSync(memo);
      this.db = fresh();
      this.card = null;
      this.paint('welcome');
    });
  },
  settings() {
    wx.openSetting({
      success: () => this.setData({ settings: false, error: '' }),
    });
  },
  privacy() {
    if (wx.openPrivacyContract)
      wx.openPrivacyContract({
        fail: () =>
          wx.showToast({ title: '请在微信查看隐私指引', icon: 'none' }),
      });
  },
  retry() {
    if (this.data.closed) {
      this.card = null;
      this.token = '';
      this.db = fresh();
      this.paint('welcome');
      return;
    }
    if (this.token && !this.card && this.data.mode === 'welcome')
      return this.route({ invite: this.token });
    this.setData({ error: '', settings: false });
  },
  onShareAppMessage() {
    const s = this.db;
    if (
      (this.data.mode === 'mine' || this.data.mode === 'pair') &&
      !this.data.example &&
      s.token &&
      s.slots !== 0
    ) {
      return {
        title: span(s.week) + '，咱俩走路谁赢得多？一天一分。',
        path: '/pages/week/index?invite=' + s.token,
        imageUrl: '/art/share.jpg',
      };
    }
    return {
      title: '一拍 · 上周你哪天走得最多？',
      path: '/pages/week/index',
      imageUrl: '/art/share.jpg',
    };
  },
});
