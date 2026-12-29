// The public client contains no server, question generator, project config or state.
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const dir = mkdtempSync(join(tmpdir(), 'yipai-client-'));
const root = join(dir, 'yipai-mcp');
try {
  for (const file of [
    'LICENSE',
    'mcp.mjs',
    'package-lock.json',
    'lib/play-mcp.mjs',
    'lib/agent-tools.mjs',
    'lib/play-guide.mjs',
    'lib/duo-cards.mjs',
    'lib/table-mcp.mjs',
    'lib/table-card.html',
    'lib/runner.mjs',
    'lib/watch.mjs',
    'public/art/logo.svg',
    'public/shared/rules.mjs',
    'public/shared/registry.mjs',
    'public/shared/competition.mjs',
    'public/shared/story.mjs',
    'public/shared/topics.mjs',
    'skills/yipai/SKILL.md',
    'skills/yipai/agents/openai.yaml',
  ]) {
    const dest = join(root, file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(file, dest);
  }
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  delete pkg.scripts;
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify(pkg, null, 2) + '\n',
  );
  mkdirSync('dist', { recursive: true });
  execFileSync(
    'tar',
    ['-czf', resolve('dist/yipai-mcp.tgz'), '-C', dir, 'yipai-mcp'],
    {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
