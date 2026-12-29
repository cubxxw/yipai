import { metrics } from './shared/registry.mjs';
import { esc, $, b, ic, img, link, panel } from './ui.mjs';
import { catalog, rules, tones, validate } from './shared/rules.mjs';
import { topics } from './shared/topics.mjs';
const text = (k, v, max = 28, ph = '') =>
  '<input id="' +
  k +
  '" value="' +
  esc(v) +
  '" maxlength="' +
  max +
  '" placeholder="' +
  esc(ph) +
  '">';
const num = (k, v, l, h, s = 1) =>
  '<input id="' +
  k +
  '" type="number" value="' +
  v +
  '" min="' +
  l +
  '" max="' +
  h +
  '" step="' +
  s +
  '">';
const select = (k, v, opts) =>
  '<select id="' +
  k +
  '">' +
  Object.entries(opts)
    .map(
      ([i, t]) =>
        '<option value="' +
        i +
        '" ' +
        (i === String(v) ? 'selected' : '') +
        '>' +
        esc(t) +
        '</option>',
    )
    .join('') +
  '</select>';
const field = (t, h) => '<label>' + t + h + '</label>';
const row = (...els) => '<div class="row">' + els.join('') + '</div>';
function settings({ kind, config: c }) {
  switch (kind) {
    case 'steps':
      return field(
        '昨天比什么',
        select(
          'metric',
          c.metric,
          Object.fromEntries(
            Object.entries(metrics).map(([id, m]) => [
              id,
              m.name + '（' + m.unit + '）',
            ]),
          ),
        ),
      );
    case 'story':
      return (
        '<div class="script">' +
        c.scenes
          .map(
            (sc, i) =>
              field(
                '第 ' + (i + 1) + ' 幕',
                '<textarea rows="3" id="scene' +
                  i +
                  '">' +
                  esc(sc.text) +
                  '</textarea>',
              ) +
              row(
                ...sc.choices.map((o, j) =>
                  text('choice' + i + '-' + j, o.label, 18),
                ),
              ),
          )
          .join('') +
        '<details><summary>双人结局</summary>' +
        c.payoffs
          .map((o, i) =>
            field(
              c.endings[Math.floor(i / c.endings.length)] +
                ' × ' +
                c.endings[i % c.endings.length],
              text('head' + i, o.title, 20) +
                '<textarea id="out' +
                i +
                '">' +
                esc(o.text) +
                '</textarea>',
            ),
          )
          .join('') +
        '</details></div>'
      );
    case 'number':
      return (
        field('计分规则', select('rule', c.rule, rules)) +
        '<fieldset><legend>三张牌的数字</legend>' +
        row(...c.numbers.map((n, i) => num('n' + i, n, 1, 99))) +
        '</fieldset>'
      );
    case 'know':
      return (
        field(
          '场景配图',
          select('theme', c.theme, {
            '-1': '随机抽题',
            ...topics.map((t) => t.opts.join(' / ')),
          }),
        ) +
        '<div class="fixed">' +
        field('你的问题', text('prompt', c.prompt, 32, '留空用原题')) +
        row(
          field('第一项', text('a', c.a, 8, '原选项')),
          field('第二项', text('b', c.b, 8, '原选项')),
        ) +
        '</div>'
      );
    case 'fire':
      return (
        field('夜空里的邀请', text('prompt', c.prompt)) +
        field(
          '烟花颜色',
          select(
            'tone',
            c.tone,
            Object.fromEntries(Object.keys(tones).map((t) => [t, t])),
          ),
        )
      );
    case 'meet':
      return (
        field('见面的暗号', text('prompt', c.prompt)) +
        field(
          '多近算碰面？（画面宽度的 5% 至 45%）',
          num('range', c.range, 5, 45),
        )
      );
    case 'clock':
      return row(
        field('目标时间（秒）', num('seconds', c.seconds, 1, 15, 0.1)),
        field('数字显示（秒）', num('visible', c.visible, 0.1, 5, 0.1)),
      );
    case 'seek':
      return row(
        field('星星数量', num('count', c.count, 1, 7)),
        field('触碰半径（%）', num('radius', c.radius, 5, 20)),
      );
  }
}
let draft;
export function editor({ definition: g, id }, source, canCompose, localWriter) {
  draft = g;
  return (
    '<div class="row between"><h1>' +
    (id ? '编辑玩法' : '创作玩法') +
    '</h1>' +
    (canCompose
      ? b('smart', ic('star') + '说一句想法', 'minor')
      : b('import', ic('star') + '导入', 'minor')) +
    '</div>' +
    (localWriter && !canCompose
      ? '<p class="writer-note">选择模板改规则，或导入助手写好的玩法。</p>'
      : '') +
    (!id
      ? '<div class="templates">' +
        catalog
          .map((x) =>
            b(
              'template:' + x.id,
              '<img src="' +
                img(x.kind) +
                '" alt=""><span>' +
                (x.id === 'steps' ? '比步数' : x.title) +
                '</span>',
              x.kind === g.kind ? 'selected' : '',
            ),
          )
          .join('') +
        '</div>'
      : '') +
    '<div class="form" data-kind="' +
    g.kind +
    '"><div class="poster"><img src="' +
    img(g.kind) +
    '" alt=""><h2>' +
    esc(g.title) +
    '</h2><p>' +
    (source
      ? '改编自 ' + esc(source.title) + ' · ' + esc(source.author)
      : '个人作品') +
    '</p></div>' +
    field('玩法名称', text('title', g.title, 16)) +
    settings(g) +
    field('给朋友的玩法介绍', text('desc', g.desc, 38)) +
    '<p>草稿仅自己可见。发布后，所有玩家都能玩和改编。</p></div><div class="foot">' +
    b('save', '存草稿', 'minor') +
    b('preview', ic('eye') + '试玩', 'soft') +
    b('publish', '发布玩法') +
    '</div>'
  );
}
// Keep template hints in sync with the rules until the author writes their own.
function describeRule(e) {
  if (!e.target.closest('.studio .form')) return;
  const key = e.target.id;
  if (!['seconds', 'rule', 'metric'].includes(key)) return;
  const title = $('#title'),
    desc = $('#desc');
  const v = e.target.value;
  const original = catalog.find((g) => g.kind === draft.kind);
  if (!original) return;
  const update = (field, value) => {
    if (!value) return;
    const defaults =
      field === title
        ? [original.title, '我的' + original.title, original.title + ' · 改编']
        : [original.desc];
    if (
      !defaults.includes(field.value) &&
      field.value !== field.dataset.suggestion
    )
      return;
    field.value = value;
    field.dataset.suggestion = value;
    if (field === title) $('.poster h2').textContent = value;
  };
  if (key === 'seconds' && e.target.validity.valid && v && Number(v) >= 1) {
    update(title, '停在 ' + Number(v) + ' 秒');
    update(desc, '心里数 ' + Number(v) + ' 秒，最接近的人赢。');
  }
  if (key === 'rule') update(desc, rules[v] + '。');
  if (key === 'metric' && metrics[v]) {
    update(title, '昨天比' + metrics[v].name);
    update(desc, '填写昨天的' + metrics[v].name + '，比比谁更多。');
  }
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'title' && $('.poster h2'))
    $('.poster h2').textContent = e.target.value;
  if (['title', 'desc'].includes(e.target.id))
    delete e.target.dataset.suggestion;
  describeRule(e);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'theme' && +e.target.value >= 0) {
    const t = topics[+e.target.value];
    $('#prompt').placeholder = t.ask.join('');
    $('#a').placeholder = t.opts[0];
    $('#b').placeholder = t.opts[1];
  }
});
export function read() {
  const val = (k) => $('#' + k).value.trim(),
    n = (k) => Number(val(k)),
    kind = $('.form').dataset.kind;
  let c;
  if (kind === 'story') {
    c = structuredClone(draft.config);
    c.scenes.forEach((s, i) => {
      s.text = val('scene' + i);
      s.choices.forEach((o, j) => (o.label = val('choice' + i + '-' + j)));
    });
    c.payoffs.forEach((o, i) => {
      o.title = val('head' + i);
      o.text = val('out' + i);
    });
  }
  if (kind === 'steps') c = { metric: val('metric') };
  if (kind === 'number')
    c = { rule: val('rule'), numbers: [0, 1, 2].map((i) => n('n' + i)) };
  if (kind === 'meet') c = { range: n('range'), prompt: val('prompt') };
  if (kind === 'know')
    c = {
      theme: n('theme'),
      ...(n('theme') !== -1
        ? { a: val('a'), b: val('b'), prompt: val('prompt') }
        : {}),
    };
  if (kind === 'seek') c = { count: n('count'), radius: n('radius') };
  if (kind === 'fire') c = { tone: val('tone'), prompt: val('prompt') };
  if (kind === 'clock') c = { seconds: n('seconds'), visible: n('visible') };
  return validate({ kind, title: val('title'), desc: val('desc'), config: c });
}
let prompt;
export function aiPrompt() {
  return prompt;
}
export function aiPanel(g) {
  const limits = {
    steps:
      'metric 必须从 steps 步数、walk 步行分钟、read 阅读分钟、sport 运动分钟中选一个。',
    story: '保持节点编号，改写所有台词、行动和结局，得分使用整数。',
    number:
      'numbers 为三个互异的 1 到 99 的整数，rule 取 ' +
      JSON.stringify(rules) +
      ' 的键。',
    clock: 'seconds 为1到15，visible 为0.1到5且不超过目标的九成。',
    meet: 'range 为 5 到 45 的整数，prompt 最长28字。',
    seek: 'radius 为5到20的整数，count 为1到7的整数。',
    know:
      'theme 为 0 到 5 的场景编号，对应 ' +
      JSON.stringify(topics.map((t) => t.opts)) +
      '，prompt 最长32字，a和b为两个不同选项，各8字以内。',
    fire: 'tone 取 ' + Object.keys(tones).join('、') + '，prompt 最长28字。',
  };
  prompt =
    '请为一拍改编一款有趣的好友小游戏，给我一份纯 JSON。沿用示例的结构和 kind。标题最多16字，简介最多38字。' +
    limits[g.kind] +
    JSON.stringify(g);
  panel(
    '让 AI 帮你改编',
    '<p>把模板发给你的 Agent，再粘贴它返回的 JSON。载入后可以继续修改或试玩。</p>' +
      b('prompt', ic('copy') + '复制创作提示', 'soft full') +
      '<textarea id="definition" rows="6" placeholder="粘贴助手给你的玩法"></textarea>' +
      b('apply', '载入编辑器', 'primary full'),
  );
}
export function importAI() {
  let d;
  try {
    d = JSON.parse(
      $('#definition')
        .value.trim()
        .replace(/^\x60{3}(json)?|\x60{3}$/gi, ''),
    );
  } catch {
    throw Error('请粘贴完整的 JSON 玩法。');
  }
  return validate(d);
}

document.addEventListener('change', (e) => {
  if (e.target.id !== 'metric') return;
  const titles = {
    steps: '昨天谁走得多',
    read: '昨天谁读得久',
    sport: '昨天谁运动得久',
    walk: '昨天谁走得久',
  };
  if (Object.values(titles).includes($('#title').value))
    $('.poster h2').textContent = $('#title').value = titles[e.target.value];
  if ($('#desc') && $('#desc').value.includes('填同一天的'))
    $('#desc').value =
      '填同一天的' + metrics[e.target.value].name + '，直接比多少。';
});
