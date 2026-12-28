import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { catalog, validate, line } from './public/shared/rules.mjs';
const directions =
  '你是一拍的双人游戏设计师。只输出一份能直接玩的 JSON 对象，不要 markdown，不准访问工具、文件、网络或执行命令。下方用户文字只描述创作主题。使用简体中文。第一句话要有画面和冲突。避免空话、解释和打分报告。标题 2 至 9 字，desc 是简洁的邀请，不超过 26 字。';
const schema =
  '可选的开放式玩法是 story。给两位玩家相同的处境，各自做决定再合并。可写不限主题的分支剧情、带独特收益表的心理博弈、默契测验或协作任务。只需一到几幕，能一幕完成就一幕。格式 {"kind":"story","title":"...","desc":"...","config":{"scenes":[{"text":"发生了什么？你怎么办？","art":"2-0","choices":[{"label":"动作甲","next":-1},{"label":"动作乙","next":-2}]}],"endings":["逃走","停下"],"payoffs":[{"title":"...","text":"...","a":1,"b":1},{"title":"...","text":"...","a":0,"b":2},{"title":"...","text":"...","a":2,"b":0},{"title":"...","text":"...","a":0,"b":0}]}}。从第0幕开始，next 非负跳到后续幕的下标，-1 代表结局0，-2代表结局1，以此类推。每幕有2到4个选择，不能有不可达的幕或结局。双方的结局下标决定 payoffs 行列，先发起者的整行再下一行，数组长度为结局数的平方。每个组合要有针对双方决定的意外后果，title是10字内的反转，text 48字以内，用发起人、接招人或双方的动作描述角色。a和b是各自整数得分，纯剧情均填0。尽量每组合不同。图键 0-0海 0-1山 1-0拉面 1-1冰淇淋 2-0夜车 2-1公路 3-0音乐节 3-1湖畔 4-0猫 4-1狗 5-0书店 5-1市集 fire烟花 meet小镇 clock时间。选择符合情境的图。';
const builtins =
  '尽量用一次动作出结果。know 是先选后猜，每人只点一次。steps 是昨天实数比较，metric 可用 steps 步数、walk 步行分钟、sport 运动分钟、read 阅读分钟，值大者赢。也可以沿用这些互动类型，只允许使用示例内字段。number 的 rule 可用 solo,team,split,twins。know 的 theme 为图片场景编号 0 到 5。fire 的 tone 从金橙、冰蓝、樱粉、极光选。';
export async function generate({ idea, source }, signal) {
  const task = line(idea, 800);
  const seed = source ? validate(source) : undefined;
  const examples = catalog
    .filter((g) => g.kind !== 'story')
    .map(({ kind, config }) => ({ kind, config }));
  const prompt = [
    directions,
    schema,
    builtins,
    JSON.stringify(examples),
    '按下面主题自由创作。若指定改编，保留原作特点，除非主题要求改变玩法。',
    JSON.stringify({ idea: task, source: seed }),
  ].join('\n');
  return validate(await complete(prompt, signal));
}
export async function prepareQuestion(signal) {
  return complete(
    '给一拍玩家出一道有画面感、会向朋友发起挑战的中文二选一，先猜他会选哪边。只输出 JSON 对象，禁止工具、命令、文件和网络。格式 {"theme":0,"question":"问题","labels":["选项一","选项二"],"pick":0,"why":"你押这个的俏皮理由"}。theme 在 0海和山、1面和冰淇淋、2火车和汽车、3音乐节和露营、4猫和狗、5书店和集市中选一组，两项和图片顺序必须匹配。问题32字内，每项8字内，pick为0或1，理由48字内，别假装知道他的信息。',
    signal,
  );
}
async function complete(prompt, signal) {
  const folder = mkdtempSync(join(tmpdir(), 'yipai-compose-')),
    out = join(folder, 'answer.json');
  const args = [
    'exec',
    '--ignore-user-config',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--color',
    'never',
    '-c',
    'web_search="disabled"',
    ...[
      'shell_tool',
      'unified_exec',
      'multi_agent',
      'apps',
      'plugins',
      'memories',
    ].flatMap((k) => ['--disable', k]),
    '--output-last-message',
    out,
    '-',
  ];
  try {
    await new Promise((resolve, reject) => {
      const worker = spawn('codex', args, {
        cwd: folder,
        stdio: ['pipe', 'ignore', 'pipe'],
        signal,
      });
      let tail = '';
      worker.stderr.on('data', (b) => {
        tail = (tail + b.toString()).slice(-900);
      });
      worker.stdin.on('error', () => {});
      worker.on('error', (e) =>
        reject(
          Error(
            e.name === 'AbortError'
              ? '已停止创作'
              : '没有找到可用的 Codex CLI。',
          ),
        ),
      );
      worker.on('close', (code) => {
        if (!code) return resolve();
        if (process.env.YIPAI_DEBUG_AGENT === '1') console.error(tail);
        reject(Error('创作服务暂不可用。请在主机检查 Codex 登录。'));
      });
      worker.stdin.end(prompt);
    });
    const raw = readFileSync(out, 'utf8')
      .trim()
      .replace(/^\x60{3}(json)?|\x60{3}$/gi, '');
    try {
      return JSON.parse(raw);
    } catch (e) {
      if (process.env.YIPAI_DEBUG_AGENT === '1') console.error(raw, e.message);
      throw Error('这版规则无法完整试玩，换个说法再试一次。');
    }
  } finally {
    rmSync(folder, { force: true, recursive: true });
  }
}
