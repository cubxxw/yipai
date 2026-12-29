import { registerPlay } from './lib/play-mcp.mjs';
import {
  links,
  localTools,
  templates,
  structured,
  resultLinks,
  errorText,
} from './lib/agent-tools.mjs';
import { guide, privateGuide } from './lib/play-guide.mjs';
import { registerTable } from './lib/table-mcp.mjs';
import { eventFeed } from './lib/watch.mjs';
// Local bridge. Credentials live outside the repository and never enter tool results.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  chmodSync,
  existsSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import { randomBytes } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
const dir = process.env.YIPAI_AGENT_DIR || join(homedir(), '.yipai');
const url = new URL(process.env.YIPAI_URL || 'http://127.0.0.1:54808');
const local = url.protocol === 'http:' && url.hostname === '127.0.0.1';
if (
  (!local && (url.protocol !== 'https:' || url.port)) ||
  url.username ||
  url.password ||
  url.href !== url.origin + '/'
)
  throw Error('请提供一拍的 HTTPS 根地址或本机地址');
const file = join(
  dir,
  local ? 'agent.key' : 'cloud-' + encodeURIComponent(url.host) + '.key',
);
async function invoke(action, args, token) {
  const res = await fetch(url.origin + '/api/agent/v1/' + action, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(Error(data.error || '请重新连接'), {
      status: res.status,
    });
  return data;
}
const pending = file + '.pending';
function credential() {
  if (existsSync(pending)) {
    const draft = JSON.parse(readFileSync(pending, 'utf8'));
    if (!existsSync(file)) return draft.token;
  }
  return readFileSync(file, 'utf8').trim();
}
async function play(action, args) {
  if (
    action === 'discover' &&
    !args.friend &&
    !existsSync(file) &&
    !existsSync(pending)
  )
    return guide(args);
  try {
    const data = await invoke(action, args, credential());
    if (!existsSync(file) && existsSync(pending)) save(credential());
    return data;
  } catch (e) {
    if (
      action === 'discover' &&
      e.status === 403 &&
      !args.friend &&
      !existsSync(file) &&
      existsSync(pending)
    )
      return guide(args);
    throw e;
  }
}
async function connect() {
  if (existsSync(file) || existsSync(pending)) {
    try {
      const { name } = await invoke('desk', {}, credential());
      if (!existsSync(file)) save(credential());
      return {
        connected: true,
        name,
        play: links(await play('discover', {}), url.origin),
      };
    } catch (e) {
      if (e.status !== 403) throw e;
      if (!existsSync(file)) {
        const draft = JSON.parse(readFileSync(pending, 'utf8'));
        if (draft.until > Date.now()) return draft.info;
      }
    }
  }
  const { code, token } = await invoke('connect', {}, '');
  const info = {
    connected: false,
    play: links(guide(), url.origin),
    open: url.origin + '/mini.html#connect=' + code,
    code: code.slice(0, 5) + '-' + code.slice(5),
    action:
      '请把 open 链接单独发给本人。打开后核对玩家和临时码，再由本人确认。十分钟内有效，打不开链接才手动输码。确认后调用 yipai_discover，根据人数和兴趣推荐一局。',
  };
  mkdirSync(dir, { mode: 0o700, recursive: true });
  writeFileSync(
    pending,
    JSON.stringify({ info, token, until: Date.now() + 600000 }),
    { mode: 0o600 },
  );
  chmodSync(pending, 0o600);
  if (existsSync(file)) renameSync(file, file + '.revoked');
  return info;
}
function save(token) {
  mkdirSync(dir, { mode: 0o700, recursive: true });
  writeFileSync(file, token, { mode: 0o600 });
  chmodSync(file, 0o600);
  if (existsSync(pending)) unlinkSync(pending);
}
// PA clients without a persistent MCP transport can discover and invoke the
// same tools. Read JSON from stdin only, never secrets or payloads in argv.
async function jsonCommand(command, name) {
  if (process.argv.length > (command === 'tools' ? 3 : 4))
    throw Object.assign(Error('参数只能通过标准输入传入 JSON 对象。'), {
      status: 400,
    });
  if (command === 'tools') {
    return {
      tools: [...localTools].map(([action, { inputSchema, ...meta }]) => ({
        name: 'yipai_' + action,
        ...meta,
        inputSchema: z.toJSONSchema(inputSchema),
      })),
    };
  }
  const action = name?.replace(/^yipai_/, '');
  const tool = localTools.get(action);
  if (!tool)
    throw Object.assign(Error('未知工具。请用 node mcp.mjs tools 查看。'), {
      status: 404,
    });
  let input;
  try {
    const raw = process.stdin.isTTY ? '' : readFileSync(0, 'utf8').trim();
    input = tool.inputSchema.safeParse(raw ? JSON.parse(raw) : {});
  } catch {
    throw Object.assign(Error('请从标准输入传入 JSON 对象。'), { status: 400 });
  }
  if (!input.success) {
    const path = input.error.issues[0].path.join('.');
    throw Object.assign(
      Error('参数不符合工具定义，请核对 ' + (path || '输入字段')),
      { status: 400 },
    );
  }
  if (action === 'connect') return connect();
  const data =
    action === 'templates' ? templates() : await play(action, input.data);
  return structured(action, resultLinks(action, data, url.origin));
}
if (['tools', 'call'].includes(process.argv[2])) {
  try {
    console.log(
      JSON.stringify(await jsonCommand(process.argv[2], process.argv[3])),
    );
  } catch (e) {
    console.error(JSON.stringify({ error: errorText(e), status: e.status }));
    process.exitCode = 1;
  }
} else if (process.argv[2] === 'connect') {
  console.log(JSON.stringify(await connect()));
} else if (process.argv[2] === 'pair') {
  // The pairing value goes through stdin. Do not put it in shell history.
  const token = readFileSync(0, 'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(token))
    throw Error('请复制连接密钥，再从标准输入传入。');
  const { name } = await invoke('desk', {}, token);
  save(token);
  console.log('已连接 ' + name);
} else if (['run', 'once', 'sync', 'ack'].includes(process.argv[2])) {
  const token = credential();
  const action = process.argv[2];
  if (action === 'sync' || action === 'ack') {
    const input = readFileSync(0, 'utf8').trim();
    console.log(
      JSON.stringify(
        resultLinks(
          action,
          await invoke(action, input ? JSON.parse(input) : {}, token),
          url.origin,
        ),
      ),
    );
  } else {
    const { runner, receiptJournal } = await import('./lib/runner.mjs');
    const scope = encodeURIComponent(process.env.YIPAI_CONTEST || 'all');
    const journal = receiptJournal(
      file + '.' + encodeURIComponent(url.host) + '.' + scope + '.receipt',
    );
    await runner(
      async (op, b) => resultLinks(op, await invoke(op, b, token), url.origin),
      action === 'run',
      process.env,
      journal,
    );
  }
} else if (process.argv[2] === 'watch') {
  const token = credential(),
    update = eventFeed();
  for (;;) {
    try {
      const data = resultLinks(
        'arena',
        await invoke('arena', {}, token),
        url.origin,
      );
      for (const e of update(data)) console.log(JSON.stringify(e));
    } catch (error) {
      if (error.status === 403) throw Error('连接已断开，停止跟踪。');
      console.error('主机暂时不可用，稍后继续。');
    }
    await new Promise((done) => setTimeout(done, 15000));
  }
} else {
  const server = new McpServer(
    { name: 'yipai', version: '0.10.0' },
    { instructions: privateGuide },
  );
  registerPlay(server, url.origin, play, connect);
  registerTable(server, url.origin, async (invite) => {
    const res = await fetch(url.origin + '/api/table', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Table ' + randomBytes(32).toString('hex'),
      },
      body: JSON.stringify({ op: 'view', invite }),
    });
    if (!res.ok) throw Error('邀请失效');
    return res.json();
  });
  await server.connect(new StdioServerTransport());
}
