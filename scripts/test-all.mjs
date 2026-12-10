// Run every ordinary test plus the five compiled-reducer tests with their fixture.
import {mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtureTests = new Set([
  'tests/actor-terminal-drain-wasm.test.mjs',
  'tests/supervisor-stop-terminal-drain.test.mjs',
  'tests/supervisor-stop-drain-fixedpoint.test.mjs',
  'tests/supervisor-stop-physical-receipt.test.mjs',
  'tests/supervisor-stop-node-worker.test.mjs',
]);
const all = ['tests', 'src'].flatMap(dir => readdirSync(join(root, dir))
  .filter(name => name.endsWith('.test.mjs')).map(name => `${dir}/${name}`)).sort();
if (new Set(all).size !== all.length) throw new Error('duplicate test inventory path');
for (const path of fixtureTests) {
  if (!all.includes(path)) throw new Error(`missing required fixture test: ${path}`);
}
const ordinary = all.filter(path => !fixtureTests.has(path));
if (!ordinary.length) throw new Error('ordinary test inventory empty');
let failed = false;
function run(executable, args) {
  const result = spawnSync(executable, args, {cwd: root, stdio: 'inherit'});
  if (result.error || result.status !== 0) {
    console.error('test command failed:', executable, args[0], result.error ?? result.signal ?? result.status);
    failed = true;
    return false;
  }
  return true;
}
const temp = mkdtempSync(join(tmpdir(), 'atto-terminal-drain-'));
try {
  const fixture = join(temp, 'drain.wasm');
  const compiled = run('clang', ['--target=wasm32-unknown-unknown', '-std=c17', '-Wall', '-Wextra', '-Werror', '-O2', '-nostdlib', '-Wl,--no-entry', '-Wl,--export=actor_terminal_drain_step', '-Wl,--export=actor_terminal_drain_refundable', 'runtime/actor_terminal_drain.c', '-o', fixture]);
  if (compiled) for (const path of fixtureTests) run(process.execPath, [path, fixture]);
  else console.error('NOT_EXECUTED: compiled reducer fixture tests', [...fixtureTests]);
  // A missing compiler fixture or a failing child makes the entire command fail.
  // The normal inventory includes LLVM-evidence tests; no implicit opt-out.
  run(process.execPath, ['--test', ...ordinary]);
} finally {
  rmSync(temp, {recursive: true, force: true});
}
if (failed) process.exitCode = 1;
