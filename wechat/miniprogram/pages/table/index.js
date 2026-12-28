const {
  games,
  score,
  errorMs,
  topic,
  topicCount,
  rank,
} = require('../../utils/table-library');
const { origin } = require('../../utils/hall-transport');
Page({
  data: { games, screen: 'choose', count: 2, top: 44, running: false },
  onLoad(q) {
    this.setData({
      top: wx.getMenuButtonBoundingClientRect().top || 44,
      invite: !!q.invite,
    });
    this.invite = /^[A-F0-9]{12}$/.test(q.invite || '') ? q.invite : '';
    wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] });
  },
  onHide() {
    this.since = null;
    this.setData({ running: false });
  },
  copy() {
    wx.setClipboardData({
      data:
        origin + '/mini.html' + (this.invite ? '#invite=' + this.invite : ''),
      success: () =>
        wx.showToast({ title: '复制成功，用浏览器打开', icon: 'none' }),
    });
  },
  count(e) {
    this.setData({
      count: Math.max(
        2,
        this.data.count + Number(e.currentTarget.dataset.step),
      ),
    });
  },
  choose(e) {
    this.game = games.find((g) => g.id === e.currentTarget.dataset.id);
    this.start();
  },
  start() {
    const g = this.game;
    this.values = [];
    this.since = null;
    if (g.kind === 'know')
      this.q =
        this.q === undefined
          ? Math.floor(Math.random() * topicCount)
          : (this.q + 1) % topicCount;
    const question = g.kind === 'know' ? topic(g, this.q) : null;
    this.setData({
      game: g,
      screen: 'play',
      player: 1,
      running: false,
      question: question?.question || g.title,
      choices: question ? question.labels : g.config.numbers || [],
      rows: [],
    });
  },
  home() {
    this.since = null;
    this.values = [];
    this.setData({ screen: 'choose', running: false });
  },
  ready() {
    this.setData({ screen: 'play', player: this.values.length + 1 });
  },
  timer() {
    if (this.data.screen !== 'play') return;
    if (!this.since) {
      this.since = Date.now();
      this.setData({ running: true });
      return;
    }
    const ms = Math.max(0, Date.now() - this.since);
    this.since = null;
    this.finish(ms);
  },
  answer(e) {
    this.finish(Number(e.currentTarget.dataset.index));
  },
  finish(value) {
    if (this.data.screen !== 'play') return;
    this.values.push(value);
    if (this.values.length !== this.data.count) {
      this.setData({ screen: 'pass', running: false });
      return;
    }
    const g = this.game,
      options = this.data.choices;
    const points =
      g.kind === 'number'
        ? score(
            g.config.rule,
            this.values.map((x) => options[x]),
          )
        : [];
    const rows = rank(
      this.values.map((x, i) => {
        const player = i + 1;
        if (g.kind === 'clock') {
          const gap = errorMs(g, { ms: x });
          return {
            player,
            value: -gap,
            answer: (x / 1000).toFixed(3) + ' 秒',
            note: '差 ' + gap + ' 毫秒',
          };
        }
        if (g.kind === 'number')
          return {
            player,
            value: points[i],
            answer: '选了 ' + options[x],
            note: points[i] + ' 分',
          };
        const right = this.values[0] === x;
        return {
          player,
          value: i === 0 ? null : Number(right),
          answer: options[x],
          note: i === 0 ? '出题人' : right ? '猜中了' : '没猜中',
        };
      }),
    );
    const wins = rows.filter((x) => x.place === 1);
    const headline =
      g.kind === 'know'
        ? rows.filter((r) => r.value === 1).length + ' 人猜中了'
        : wins.length > 1
          ? '并列第一'
          : '玩家 ' + wins[0].player + ' 赢了';
    this.setData({ screen: 'result', rows, running: false, headline });
  },
});
