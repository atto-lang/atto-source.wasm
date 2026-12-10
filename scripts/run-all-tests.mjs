// Run ordinary Node tests and required fixture/compiler-dependent suites separately.
// Do not count required fixture tests as skipped or substitute a mock reducer.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixtureTests = [
  'tests/actor-terminal-drain-wasm.test.mjs',
  'tests/supervisor-stop-terminal-drain.test.mjs',
  'tests/supervisor-stop-drain-fixedpoint.test.mjs',
  'tests/supervisor-stop-physical-receipt.test.mjs',
  'tests/supervisor-stop-node-worker.test.mjs',
];
const deliveryTest = 'tests/attoxp-delivery-v1.test.mjs';
const required = new Set([...fixtureTests, deliveryTest]);
const all = ['tests', 'src'].flatMap(dir =>
  readdirSync(join(root, dir)).filter(name => name.endsWith('.test.mjs')).sort()
    .map(name => `${dir}/${name}`));
for (const file of required) {
  if (!all.includes(file)) throw new Error('Missing required fixture test: ' + file);
}
const ordinary = all.filter(file => !required.has(file));
if (!ordinary.length) throw new Error('Ordinary test inventory empty');
let failed = false;
function run(label, executable, args) {
  console.log('[test-suite] ' + label);
  const result = spawnSync(executable, args, { cwd: root, stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    console.error('[test-suite] FAILED ' + label, result.error ?? result.signal ?? result.status);
    failed = true;
    return false;
  }
  return true;
}
const work = mkdtempSync(join(tmpdir(), 'atto-terminal-drain-'));
try {
  const wasm = join(work, 'drain.wasm');
  if (run('compile source-owned terminal drain reducer', 'clang', [
    '--target=wasm32-unknown-unknown', '-std=c17', '-Wall', '-Wextra', '-Werror',
    '-O2', '-nostdlib', '-Wl,--no-entry', '-Wl,--export=actor_terminal_drain_step',
    '-Wl,--export=actor_terminal_drain_refundable', 'runtime/actor_terminal_drain.c', '-o', wasm,
  ])) {
    for (const file of fixtureTests) run(file, process.execPath, [file, wasm]);
  } else {
    console.error('[test-suite] All five terminal-drain fixture tests NOT_EXECUTED');
  }
  // CI provisions reviewed public LLVM evidence using delivery-specific names.
  // Missing evidence fails inside the required delivery test, never a skip.
  // Legacy local callers may use the explicit compiler wrapper themselves.
  run(deliveryTest, process.execPath, ['--test', deliveryTest]);
  run('ordinary Node test discovery', process.execPath, ['--test', ...ordinary]);
} finally {
  rmSync(work, { recursive: true, force: true });
}
if (failed) process.exitCode = 1;
