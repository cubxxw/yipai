const api = require('../../utils/hall-transport');
const stamp = () =>
  Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const titles = {
  friends: '朋友',
  join: '进房间',
  profile: '我的一拍',
  custom: '我出题',
  games: '选个游戏',
  metric: '自定义比赛',
  invite: '邀请朋友',
  history: '一起玩过',
  members: '房间成员',
  race: '每日赛',
  preview: '朋友的邀请',
  agent: '个人 Agent',
};
const picture = (g) =>
  g.kind === 'daily'
    ? g.id === 'daily-read'
      ? 'meet'
      : g.id === 'daily-run'
        ? 'race'
        : g.id === 'daily-steps'
          ? 'scene'
          : 'steps'
    : g.kind;
function people(db, room) {
  const friends = db.edges.filter((p) => p.status === 'friend');
  const seats = room?.team || [];
  const present = seats.map((x) => x.id);
  return {
    friends,
    others: db.edges.filter((p) => p.status !== 'friend'),
    available: friends
      .filter((p) => !present.includes(p.id))
      .map((p) => ({ ...p, invited: room?.invited.includes(p.id) || false })),
    players: seats.map((p) => ({
      ...p,
      me: p.id === db.me.id,
      host: p.id === room.owner,
      ready: (room.played || []).includes(p.id),
      status: db.edges.find((x) => x.id === p.id)?.status || 'add',
    })),
  };
}
function shape(db) {
  const games = db.games.map((g) => ({ ...g, image: picture(g) }));
  const room = db.room;
  const race = db.race || room;
  const phase = race?.daily;
  const rows = phase?.board || [];
  const daily = phase
    ? {
        ...phase,
        canRecord:
          phase.joined &&
          rows.length > 1 &&
          (!phase.week || phase.week.state === 'playing'),
        rows: rows.map((p) => ({
          ...p,
          name: p.id === db.me.id ? '你' : p.name,
          valueText: p.value == null ? '待记录' : p.value + ' ' + race.g.unit,
        })),
      }
    : null;
  return {
    ...db,
    ...people(db, room),
    agent: db.agent || null,
    room: room || null,
    preview: null,
    race: db.race || null,
    match: race?.g || null,
    daily,
    quick: games.filter((x) => x.kind !== 'daily'),
    sports: games.filter((x) => x.kind === 'daily'),
    codeText: room?.code?.match(/.{1,4}/g)?.join(' ') || '',
    nickname: db.me.name.slice(0, 1),
    headline: (new Date().getHours() >= 17 ? '今晚' : '今天') + '，和谁玩？',
    hasNews: db.invites.length || db.edges.some((e) => e.status === 'pending'),
  };
}
Page({
  data: {
    screen: 'home',
    top: 18,
    web: api.web,
    busy: false,
    loaded: false,
    room: null,
    preview: null,
    error: '',
    running: false,
    feedback: '',
    low: false,
  },
  onLoad(q) {
    const box = wx.getMenuButtonBoundingClientRect();
    this.setData({ top: api.web ? 12 : box.top || 40 });
    this.visible = true;
    this.fields = {};
    this.backTo = [];
    this.requestId = 0;
    this.initial = q?.invite
      ? { op: 'preview', code: q.invite }
      : q?.room
        ? { op: 'room', id: q.room }
        : { op: 'home' };
    this.load(this.initial);
  },
  onShow() {
    this.visible = true;
    if (this.data.loaded) this.poll();
    this.schedule();
  },
  onHide() {
    this.visible = false;
    this.stop();
    this.cancelTimer();
  },
  onUnload() {
    this.visible = false;
    this.stop();
    this.cancelTimer();
  },
  onPullDownRefresh() {
    this.reload().finally(() => wx.stopPullDownRefresh());
  },
  stop() {
    clearTimeout(this.polling);
  },
  schedule() {
    this.stop();
    if (this.visible)
      this.polling = setTimeout(
        () => this.poll(),
        ['room', 'members', 'invite'].includes(this.data.screen) ? 2300 : 4800,
      );
  },
  async poll() {
    if (!this.visible) return;
    const { screen, busy, running, loaded } = this.data;
    if (
      !busy &&
      !running &&
      loaded &&
      !this.dirty &&
      ['room', 'members', 'invite', 'home', 'friends', 'race'].includes(screen)
    ) {
      await this.load(this.readTarget(), screen, true);
    }
    this.schedule();
  },
  readTarget() {
    const { screen, room, race } = this.data;
    if (screen === 'race' && race)
      return { op: 'race', contest: race.g.contest };
    if (screen === 'preview') return this.pendingInvite;
    if (room && ['room', 'members', 'history', 'invite'].includes(screen))
      return { op: 'room', id: room.id };
    return { op: 'home' };
  },
  reload() {
    return this.load(
      this.data.loaded ? this.readTarget() : this.initial,
      this.data.loaded ? this.data.screen : undefined,
    );
  },
  async load(b, screen, silent = false) {
    if (!silent && this.data.busy) return;
    const id = ++this.requestId;
    if (!silent) this.setData({ busy: true, error: '' });
    try {
      const db = await api.call(b);
      if (
        id !== this.requestId ||
        (silent && (this.dirty || this.data.running))
      )
        return;
      // If the host starts a round while a player checks the roster, bring them back to play.
      if (silent && db.room && db.room.seq !== this.data.room?.seq) {
        screen = 'room';
        this.backTo = [];
      }
      const target = db.preview
        ? 'preview'
        : db.room
          ? screen && ['members', 'invite', 'history'].includes(screen)
            ? screen
            : 'room'
          : db.race
            ? 'race'
            : screen && ['friends', 'agent', 'profile'].includes(screen)
              ? screen
              : 'home';
      const sig = JSON.stringify(db);
      if (silent && sig === this.sig && !this.data.error) return;
      if (db.preview) this.pendingInvite = b;
      this.sig = sig;
      const payload = db.preview
        ? { preview: db.preview, me: db.me, room: null }
        : shape(db);
      if (!silent) {
        this.fields = {};
        this.dirty = false;
        this.failed = null;
        if (target !== this.data.screen) this.backTo = [];
      }
      const reset =
        target !== this.data.screen || db.room?.seq !== this.data.room?.seq;
      if (reset) this.cancelTimer();
      this.setData({
        ...payload,
        title: titles[target] || '',
        screen: target,
        error: '',
        loaded: true,
        busy: false,
        running: false,
        low: false,
      });
      if (reset) wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      if (api.web) api.address(db.room?.id, db.preview ? b.code : '');
      if (db.room?.host) wx.showShareMenu({ menus: ['shareAppMessage'] });
      else wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {
      if (id !== this.requestId) return;
      if (!silent) this.failed = { b, screen };
      this.setData({ error: e.message || '连接中断，请重试', busy: false });
    } finally {
      this.schedule();
    }
  },
  retry() {
    if (this.failed) return this.load(this.failed.b, this.failed.screen);
    return this.reload();
  },
  home() {
    this.cancelTimer();
    this.backTo = [];
    this.dirty = false;
    this.fields = {};
    return this.load({ op: 'home' });
  },
  open(screen, remember = true) {
    if (this.data.busy) return;
    this.requestId++;
    this.cancelTimer();
    if (remember) this.backTo.push(this.data.screen);
    this.fields = {};
    this.dirty = false;
    this.failed = null;
    this.setData({
      screen,
      title: titles[screen] || '',
      error: '',
      busy: false,
      running: false,
      low: false,
    });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  nav(e) {
    this.open(e.currentTarget.dataset.to);
  },
  back() {
    const prev = this.backTo.pop();
    if (prev && prev !== 'room') return this.open(prev, false);
    if (prev === 'room' && this.data.room)
      return this.load({ op: 'room', id: this.data.room.id });
    return this.home();
  },
  field(e) {
    this.fields[e.currentTarget.dataset.field] = e.detail.value.trim();
    this.dirty = true;
    if (!this.data.busy) this.requestId++;
  },
  message(title) {
    wx.showToast({ title, icon: 'none' });
  },
  create(e) {
    const friend = e.currentTarget.dataset.friend;
    return this.load({
      op: 'create',
      stamp: stamp(),
      friends: friend ? [friend] : [],
    });
  },
  game(e) {
    const { game, version } = e.currentTarget.dataset;
    if (game === 'custom' || game === 'metric') return this.open(game);
    return this.start({ game, version: version ? Number(version) : undefined });
  },
  start(data) {
    const room = this.data.room;
    const start = () =>
      this.load({
        op: room ? 'next' : 'create',
        id: room?.id,
        seq: room?.seq,
        stamp: stamp(),
        ...data,
      });
    if (
      room?.seq &&
      !room.sealed &&
      room.g.kind !== 'daily' &&
      room.played.length
    ) {
      return this.confirm(
        '换一个游戏？',
        '这局还有人没完成，换游戏后本局不计胜负。',
        start,
      );
    }
    return start();
  },
  submitCustom() {
    const { question, a, b } = this.fields;
    if (!question || !a || !b || a === b)
      return this.message('写下问题和两个不同的选项');
    return this.start({ game: 'custom', question, a, b });
  },
  submitMetric() {
    const { title, unit } = this.fields;
    if (!title || !unit) return this.message('写下比赛名称和单位');
    return this.start({
      game: 'metric',
      title,
      unit,
      direction: this.data.low ? 'low' : 'high',
    });
  },
  toggleRule() {
    this.setData({ low: !this.data.low });
  },
  again() {
    const g = this.data.room.g;
    if (g.id === 'custom' || g.agentCard) return this.open('custom');
    return this.start({ game: g.id });
  },
  room(e) {
    return this.load({ op: 'room', id: e.currentTarget.dataset.id });
  },
  join() {
    const raw = this.fields.code || '';
    const code = (raw.split('invite=').pop().split('&')[0] || '')
      .replace(/[ -]/g, '')
      .toUpperCase();
    if (!/^[0-9A-F]{12}$/.test(code))
      return this.message('请输入 12 位房间码或邀请链接');
    return this.load({ op: 'preview', code });
  },
  accept(e) {
    const id = e.currentTarget.dataset.id;
    if (id) return this.load({ op: 'enter', id });
    return this.load({
      ...this.pendingInvite,
      op: 'enter',
      name: this.fields.name,
    });
  },
  decline(e) {
    return this.load({ op: 'decline', id: e.currentTarget.dataset.id });
  },
  invite(e) {
    return this.load(
      {
        op: 'invite',
        id: this.data.room.id,
        friends: [e.currentTarget.dataset.id],
      },
      'invite',
    );
  },
  confirm(title, content, fn) {
    return wx.showModal({
      title,
      content,
      success: (r) => {
        if (r.confirm) fn();
      },
    });
  },
  rotate() {
    return this.confirm(
      '更换房间码？',
      '旧链接和旧房间码会立即失效。已加入的人保留。',
      () => this.load({ op: 'rotate', id: this.data.room.id }, 'members'),
    );
  },
  leave() {
    const { id, host } = this.data.room;
    this.confirm(
      host ? '解散房间？' : '离开房间？',
      (host ? '所有人将无法再进入。' : '下次需要重新加入。') +
        '已经参加的每日赛会单独保留。',
      () => this.load({ op: 'leave', id }),
    );
  },
  profile() {
    return this.load(
      {
        op: 'profile',
        name: this.fields.name || this.data.me.name,
        avatar: this.data.me.avatar,
      },
      'profile',
    );
  },
  friend(e) {
    const { id, action } = e.currentTarget.dataset;
    const del = action === 'remove';
    const go = () =>
      this.load(
        {
          op: 'friend',
          id,
          code: id ? undefined : this.fields.friend,
          remove: del,
          room: this.data.room?.id,
        },
        this.data.screen,
      );
    if (del)
      return this.confirm('移除这位朋友？', '已经加入的房间不会改变。', go);
    if (!id && !this.fields.friend) return this.message('请填写好友码');
    return go();
  },
  copy(e) {
    const kind = e.currentTarget.dataset.kind;
    const text =
      kind === 'skill'
        ? '请阅读 ' +
          api.origin +
          '/SKILL.md，为我的一拍账号申请连接码，等我在一拍里完成确认。'
        : kind === 'player'
          ? this.data.me.code
          : kind === 'site'
            ? api.origin + '/mini.html'
            : kind === 'room'
              ? this.data.room.code
              : this.url();
    wx.setClipboardData({
      data: text,
      success: () => this.message(kind ? '已复制' : '已复制邀请链接'),
      fail: () => this.message('复制失败，请使用房间码'),
    });
  },
  url() {
    return api.origin + '/mini.html#invite=' + this.data.room.code;
  },
  share() {
    return api.share(this.url(), this.data.room.g?.title || '来一拍玩一局');
  },
  onShareAppMessage() {
    const r = this.data.room;
    if (!r?.host)
      return { title: '一拍 · 和朋友一起玩', path: '/pages/hall/index' };
    return {
      title: r.g ? '来一拍玩「' + r.g.title + '」' : '我开好房间了，一起来玩',
      path: '/pages/hall/index?invite=' + r.code,
    };
  },
  cancelTimer() {
    this.since = 0;
    if (this.data.running) this.setData({ running: false });
  },
  timer() {
    if (this.data.busy) return;
    if (this.since) {
      const t = Date.now() - this.since;
      this.since = 0;
      this.setData({ running: false });
      return this.play(Math.max(0, t));
    }
    this.requestId++;
    this.since = Date.now();
    this.setData({ running: true, error: '' });
  },
  choose(e) {
    return this.play(Number(e.currentTarget.dataset.value));
  },
  play(value) {
    const r = this.data.room;
    return this.load({ op: 'play', id: r.id, seq: r.seq, value });
  },
  race(e) {
    return this.load({ op: 'race', contest: e.currentTarget.dataset.id });
  },
  competition(op, extra) {
    const { room, match } = this.data;
    return this.load({
      op,
      id: room?.id,
      seq: room?.seq,
      contest: match.contest,
      ...extra,
    });
  },
  stopRace() {
    const host = this.data.daily.host;
    this.confirm(
      host ? '结束这场比赛？' : '退出这场比赛？',
      host ? '所有人将停止记分，房间保留。' : '停止跟赛并移除今天的成绩。',
      () => this.competition('stop-race'),
    );
  },
  reports() {
    if (api.web) api.reports();
  },
  enroll() {
    return this.competition('enroll');
  },
  record() {
    const value = Number(this.fields.amount);
    if (!this.fields.amount || !Number.isFinite(value) || value < 0)
      return this.message('请填写有效成绩');
    return this.competition('record', {
      value,
      day: this.data.daily.day,
      revision: this.data.daily.revision,
    });
  },
  track() {
    if (!this.data.agent) return this.open('agent');
    const on = !this.data.daily.tracking;
    this.confirm(
      on ? '让 Agent 跟这场比赛？' : '停止跟赛？',
      on
        ? '它能查看排名、写入你的成绩并读取战报。'
        : '暂停这场比赛的读写和跟踪。',
      () => this.competition('track', { on }),
    );
  },
  connect() {
    if (!this.fields.pin) return this.message('请填写连接码');
    this.confirm(
      '连接个人 Agent？',
      '只输入你自己的 Agent 刚申请的连接码。每场比赛仍需单独授权。',
      () =>
        this.load(
          {
            op: 'confirm-device',
            code: this.fields.pin,
            room: this.data.room?.id,
          },
          'agent',
        ),
    );
  },
  unlink() {
    this.confirm('断开 Agent？', '会同时撤销各场比赛的跟赛权限。', () =>
      this.load({ op: 'unpair' }, 'agent'),
    );
  },
  social() {
    const on = !this.data.social;
    this.confirm(
      on ? '允许查看好友与对局？' : '关闭好友与对局授权？',
      on
        ? '允许读取好友、房间概况、游戏和作品，提议新比赛。仍需你本人确认邀请。'
        : '已单独授权的每日赛不受影响。',
      () => this.load({ op: 'social', on }, 'agent'),
    );
  },
  week() {
    if (api.web) api.week();
    else wx.navigateTo({ url: '/pages/week/index' });
  },
  more() {
    if (api.web) api.more();
  },
});
