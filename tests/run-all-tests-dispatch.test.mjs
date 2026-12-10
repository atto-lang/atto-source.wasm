// Harness-only controls: tiny child fixtures exercise dispatch/failure propagation.
// The compiled reducer is real; these are not full supervisor/LLVM guest tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const fixtureNames = [
  'actor-terminal-drain-wasm', 'supervisor-stop-terminal-drain',
  'supervisor-stop-drain-fixedpoint', 'supervisor-stop-physical-receipt',
  'supervisor-stop-node-worker',
];
const fixtureBody = `import assert from 'node:assert/strict';
import { readFileSync, appendFileSync } from 'node:fs';
const { instance } = await WebAssembly.instantiate(readFileSync(process.argv[2]));
assert.equal(instance.exports.actor_terminal_drain_step(0, 0), 1);
appendFileSync('observed.txt', process.argv[1].split(/[\\\\/]/).pop() + '\\n');
`;
const ordinaryBody = `import { appendFileSync } from 'node:fs';
appendFileSync('observed.txt', 'ordinary\\n');
`;

const deliveryBody = `import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
appendFileSync('observed.txt', 'delivery\\n');
assert.equal(process.env.ATTOXP_DELIVERY_LLVM_COMPILER, '/fixture-only/compiler');
assert.equal(process.env.ORESLANG_LLVM_COMPILER, undefined);
`;

function runScenario(t, kind) {
  const root = mkdtempSync(join(tmpdir(), 'atto-dispatch-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['scripts', 'runtime', 'tests', 'src', 'scratch']) mkdirSync(join(root, dir));
  copyFileSync(new URL('../scripts/run-all-tests.mjs', import.meta.url), join(root, 'scripts/run-all-tests.mjs'));
  copyFileSync(new URL('../runtime/actor_terminal_drain.c', import.meta.url), join(root, 'runtime/actor_terminal_drain.c'));
  for (const name of fixtureNames) {
    if (kind === 'missing' && name === fixtureNames[0]) continue;
    writeFileSync(join(root, 'tests', name + '.test.mjs'), fixtureBody +
      (kind === 'fixture-fails' && name === fixtureNames[0] ? '\nprocess.exitCode = 7;\n' : ''));
  }
  if (kind !== 'missing-delivery') writeFileSync(join(root, 'tests', 'attoxp-delivery-v1.test.mjs'), deliveryBody);
  if (kind !== 'empty-ordinary') writeFileSync(join(root, 'src', 'ordinary.test.mjs'), ordinaryBody +
    (kind === 'ordinary-fails' ? '\nprocess.exitCode = 9;\n' : ''));
  if (kind === 'compile-fails') writeFileSync(join(root, 'runtime/actor_terminal_drain.c'), '#error controlled compile failure\n');
  // Use an isolated temporary directory so cleanup can be asserted.
  const env = { ...process.env, TMPDIR: join(root, 'scratch') };
  delete env.NODE_TEST_CONTEXT;
  delete env.ORESLANG_LLVM_COMPILER;
  if (kind === 'delivery-fails') delete env.ATTOXP_DELIVERY_LLVM_COMPILER;
  else env.ATTOXP_DELIVERY_LLVM_COMPILER = '/fixture-only/compiler';
  const result = spawnSync(process.execPath, [join(root, 'scripts/run-all-tests.mjs')], {
    cwd: kind === 'foreign-cwd' ? join(root, 'scratch') : root, env, encoding: 'utf8', timeout: 60000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, ['pass', 'foreign-cwd'].includes(kind) ? 0 : 1, result.stdout + result.stderr);
  assert.deepEqual(readdirSync(join(root, 'scratch')), [], 'compiled fixture temporary directory leaked');
  const observedPath = join(root, 'observed.txt');
  if (['missing', 'missing-delivery', 'empty-ordinary'].includes(kind)) {
    assert.match(result.stderr, kind === 'empty-ordinary' ? /Ordinary test inventory empty/ : /Missing required fixture test/);
    assert.throws(() => readFileSync(observedPath), { code: 'ENOENT' });
  } else {
    const observed = readFileSync(observedPath, 'utf8').trim().split('\n').sort();
    const expected = kind === 'compile-fails' ? ['delivery', 'ordinary'] :
      ['delivery', 'ordinary', ...fixtureNames.map(name => name + '.test.mjs')].sort();
    assert.deepEqual(observed, expected, 'wrong lane execution or duplicate invocation');
    if (kind === 'compile-fails') assert.match(result.stderr, /All five terminal-drain fixture tests NOT_EXECUTED/);
    if (kind === 'fixture-fails') assert.match(result.stderr, /FAILED tests\/actor-terminal-drain-wasm/);
    if (kind === 'delivery-fails') assert.match(result.stderr, /FAILED tests\/attoxp-delivery-v1/);
    if (kind === 'ordinary-fails') assert.match(result.stderr, /FAILED ordinary Node test discovery/);
  }
}
for (const kind of ['pass', 'foreign-cwd', 'empty-ordinary', 'missing', 'missing-delivery', 'compile-fails', 'fixture-fails', 'delivery-fails', 'ordinary-fails']) {
  test('full-suite dispatcher: ' + kind, t => runScenario(t, kind));
}
