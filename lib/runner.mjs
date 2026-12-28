// A trusted, local sidecar. Paths come only from the operator's environment.
// No shell, remote commands or model credentials are needed.
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function execute(path, input, args = [], capture = true) {
  if (!isAbsolute(path)) throw Error('请为本机适配器提供绝对路径');
  return new Promise((resolve, reject) => {
    const child = spawn(path, args, {
      stdio: ['pipe', capture ? 'pipe' : 'ignore', 'ignore'],
      shell: false,
    });
    let output = '';
    if (capture) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (s) => {
        output += s;
      });
    }
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve(output) : reject(Error('适配器未确认')),
    );
    child.stdin.end(input);
  });
}
const macNotification = `ObjC.import("Foundation");
const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile, $.NSUTF8StringEncoding));
const app=Application.currentApplication();
app.includeStandardAdditions = true;
app.displayNotification(text,{withTitle:"一拍 · 每日赛"});`;
export function adapters(env = process.env) {
  const reader = env.YIPAI_READER,
    source = env.YIPAI_INPUT,
    sink = env.YIPAI_DELIVER;
  if (reader && source) throw Error('请只选一个数据源');
  if (
    [reader, source, sink === 'macos' ? null : sink].some(
      (x) => x && !isAbsolute(x),
    )
  )
    throw Error('数据文件和程序都需要绝对路径');
  if (sink === 'macos' && process.platform !== 'darwin')
    throw Error('macos 通知需要 macOS');
  return {
    read:
      reader || source
        ? async (context) => {
            const data = JSON.parse(
              reader
                ? await execute(reader, JSON.stringify(context) + '\n')
                : await readFile(source, 'utf8'),
            );
            if (!Array.isArray(data.readings))
              throw Error('需要 readings 数组');
            return data.readings.map(
              ({ id, kind, unit, day, asOf, value, correction }) => ({
                id,
                kind,
                unit,
                day,
                asOf,
                value,
                correction,
              }),
            );
          }
        : null,
    deliver: sink
      ? async (item) => {
          if (sink === 'macos')
            await execute(
              '/usr/bin/osascript',
              item.title + '\n' + item.text,
              ['-l', 'JavaScript', '-e', macNotification],
              false,
            );
          else await execute(sink, JSON.stringify(item) + '\n', [], false);
        }
      : null,
  };
}
export async function cycle(call, { read, deliver }) {
  let snapshot = await call('sync', {});
  const faults = [];
  const tasks = snapshot.jobs
    .filter((j) => j.days.length)
    .map(({ id, kind, unit, days }) => ({ id, kind, unit, days }));
  if (read && tasks.length) {
    let readings = [];
    try {
      readings = await read({
        clock: snapshot.clock,
        me: snapshot.me,
        jobs: tasks,
      });
      if (!Array.isArray(readings)) throw Error('readings');
    } catch {
      faults.push('source');
      readings = [];
    }
    if (readings.length) snapshot = await call('sync', { readings });
  }
  const outcomes = snapshot.outcomes.map(({ status }) => status);
  if (outcomes.some((s) => s === 'rejected' || s === 'needs_correction'))
    faults.push('reading');
  let sent = 0;
  if (deliver)
    for (const item of snapshot.deliveries) {
      try {
        await deliver(item);
      } catch {
        faults.push('delivery');
        continue;
      }
      const reply = await call('ack', { keys: [item.key] });
      sent += reply.accepted.length;
    }
  return {
    clock: snapshot.clock,
    tracked: snapshot.jobs.length,
    outcomes,
    sent,
    pending: snapshot.deliveries.length - sent,
    faults,
  };
}
export async function runner(call, repeat, env = process.env) {
  const io = adapters(env);
  const seconds = Number(env.YIPAI_EVERY_SECONDS || 300);
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw Error('同步间隔应为正秒数');
  if (!io.read && !io.deliver)
    throw Error('请设置 YIPAI_INPUT、YIPAI_READER 或 YIPAI_DELIVER');
  do {
    try {
      const state = await cycle(call, io);
      console.log(JSON.stringify(state));
      if (!repeat && state.faults.length) process.exitCode = 1;
    } catch (e) {
      if (e.status === 403) throw Error('连接已撤销，停止调度');
      if (!repeat) throw Error('未完成同步，请检查网络和配对');
      console.error('本轮未完成，下次重新核对。');
    }
    if (repeat) {
      const next = Date.now() + seconds * 1000;
      while (Date.now() < next)
        await delay(Math.min(next - Date.now(), 2147483647));
    }
  } while (repeat);
}
