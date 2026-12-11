import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = fileURLToPath(new URL('../runtime/actor_terminal_drain.c', import.meta.url));
const valid = new Map([['0:0', 1], ['1:1', 2], ['1:2', 5], ['2:3', 3], ['3:4', 4], ['3:5', 5]]);
const values = [...Array.from({length: 256}, (_, i) => i),
  256, 65535, 65536, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff];
const pairs = values.flatMap(p => values.map(e => [p, e]));
const expected = (p, e) => [valid.get(`${p}:${e}`) ?? -1, Number(p === 4)];
const flags = ['-std=c17', '-Wall', '-Wextra', '-Werror', '-O2'];
function run(program, args, input) {
  const r = spawnSync(program, args, {input, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024});
  assert.ifError(r.error);
  assert.equal(r.status, 0, `${program}: ${r.stderr || r.signal}`);
  return r.stdout;
}
async function wasm(c, out) {
  run('clang', ['--target=wasm32-unknown-unknown', ...flags, '-nostdlib', '-Wl,--no-entry',
    '-Wl,--export=actor_terminal_drain_step', '-Wl,--export=actor_terminal_drain_refundable', c, '-o', out]);
  const module = await WebAssembly.compile(readFileSync(out));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  return (await WebAssembly.instantiate(module)).exports;
}
function observe(exports, p, e) {
  return [exports.actor_terminal_drain_step(p, e), exports.actor_terminal_drain_refundable(p)];
}

test('native C and Wasm terminal drain agree with independent transition relation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'atto-drain-parity-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const driver = join(dir, 'driver.c'), native = join(dir, 'native');
  writeFileSync(driver, `#include <stdio.h>\n#include <limits.h>\n_Static_assert(UINT_MAX == 4294967295U, "requires 32-bit unsigned");\nint actor_terminal_drain_step(unsigned, unsigned);\nint actor_terminal_drain_refundable(unsigned);\nint main(void) {\n unsigned p,e; int read;\n while ((read=scanf("%u %u", &p, &e)) == 2)\n   printf("%d %d\\n", actor_terminal_drain_step(p,e), actor_terminal_drain_refundable(p));\n return read == EOF && !ferror(stdin) && !ferror(stdout) ? 0 : 1;\n}\n`);
  run('clang', [...flags, source, driver, '-o', native]);
  const output = run(native, [], pairs.map(([p,e]) => `${p} ${e}\n`).join('')).trimEnd().split('\n');
  assert.equal(output.length, pairs.length);
  const exports = await wasm(source, join(dir, 'drain.wasm'));
  for (let i = 0; i < pairs.length; i++) {
    const [p,e] = pairs[i], oracle = expected(p,e), ctx = `phase=${p} event=${e}`;
    assert.deepEqual(output[i].split(' ').map(Number), oracle, `native ${ctx}`);
    assert.deepEqual(observe(exports,p,e), oracle, `Wasm ${ctx}`);
  }
  const original = readFileSync(source, 'utf8');
  const controls = [
    ['refund-quarantine', 'return phase == 4;', 'return phase == 4 || phase == 5;', 5, 0],
    ['accept-invalid-event', 'if (event == 0) return 1;', 'if (event <= 6) return 1;', 0, 6],
    ['wrong-terminal-transition', 'if (event == 4) return 4;', 'if (event == 4) return 5;', 3, 4],
  ];
  for (const [name, before, after, p, e] of controls) {
    assert.equal(original.split(before).length, 2, `mutation anchor ${name}`);
    const c = join(dir, `${name}.c`);
    writeFileSync(c, original.replace(before, after));
    const mutant = await wasm(c, join(dir, `${name}.wasm`));
    assert.notDeepEqual(observe(mutant,p,e), expected(p,e), `detect ${name}`);
  }
  console.log(`PASS NATIVE_WASM_DRAIN_PARITY pairs=${pairs.length} backend_comparisons=${pairs.length*2} mutant_controls=${controls.length}`);
});
