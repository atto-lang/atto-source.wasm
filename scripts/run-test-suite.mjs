import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtureTests = new Set([
  'tests/actor-terminal-drain-wasm.test.mjs',
  'tests/supervisor-stop-terminal-drain.test.mjs',
  'tests/supervisor-stop-drain-fixedpoint.test.mjs',
  'tests/supervisor-stop-physical-receipt.test.mjs',
  'tests/supervisor-stop-node-worker.test.mjs',
]);
const all = ['tests', 'src'].flatMap(dir => readdirSync(join(root, dir))
  .filter(name => name.endsWith('.test.mjs')).sort().map(name => `${dir}/${name}`));
for (const path of fixtureTests) {
  if (!all.includes(path)) throw new Error(`required fixture test missing: ${path}`);
}
let failed = false;
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    failed = true;
    console.error(`FAILED ${command} ${args.join(' ')}: ${result.error ?? result.signal ?? result.status}`);
    return false;
  }
  return true;
}
const dir = mkdtempSync(join(tmpdir(), 'atto-drain-suite-'));
try {
  const fixture = join(dir, 'drain.wasm');
  if (run('clang', ['--target=wasm32-unknown-unknown', '-std=c17', '-Wall', '-Wextra', '-Werror', '-O2', '-nostdlib', '-Wl,--no-entry', '-Wl,--export=actor_terminal_drain_step', '-Wl,--export=actor_terminal_drain_refundable', 'runtime/actor_terminal_drain.c', '-o', fixture])) {
    for (const test of fixtureTests) run(process.execPath, [test, fixture]);
  }
  const ordinary = all.filter(path => !fixtureTests.has(path));
  if (ordinary.length) run(process.execPath, ['--test', ...ordinary]);
  else throw new Error('ordinary test inventory empty');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
