// Actual C-to-Wasm reducer; no claim about external worker cleanup or Rust execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const transitions = new Map([[0, 1], [257, 2], [258, 5], [515, 3], [772, 4], [773, 5]]);
const source = fileURLToPath(new URL('../runtime/actor_terminal_drain.c', import.meta.url));

test('compiled terminal drain rejects the entire invalid byte domain and wide i32 aliases', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'atto-drain-domain-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'reducer.wasm');
  const build = spawnSync('clang', [
    '--target=wasm32-unknown-unknown', '-std=c17', '-Wall', '-Wextra', '-Werror',
    '-O2', '-nostdlib', '-Wl,--no-entry', '-Wl,--export=actor_terminal_drain_step',
    '-Wl,--export=actor_terminal_drain_refundable', source, '-o', output,
  ], { encoding: 'utf8', timeout: 30000 });
  assert.ifError(build.error);
  assert.equal(build.signal, null);
  assert.equal(build.status, 0, build.stderr);
  const module = await WebAssembly.compile(readFileSync(output));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const { actor_terminal_drain_step: step, actor_terminal_drain_refundable: refundable } = (await WebAssembly.instantiate(module)).exports;
  let admitted = 0, rejected = 0, refundChecks = 0;
  for (let phase = 0; phase < 256; phase++) {
    assert.equal(refundable(phase), Number(phase === 4)); refundChecks++;
    for (let event = 0; event < 256; event++) {
      const expected = transitions.get(phase * 256 + event) ?? -1;
      assert.equal(step(phase, event), expected, `${phase}:${event}`);
      if (expected < 0) rejected++; else admitted++;
    }
  }
  // All values here are distinct unsigned 32-bit bit patterns, not JS values outside i32.
  // Low-byte aliases of legitimate phase/event codes must not be admitted.
  const wide = [256, 257, 258, 259, 260, 261, 65536, 65537, 65540,
    0x7fffffff, 0x80000000, 0x80000004, 0xffffff00, 0xffffff04, 0xffffffff];
  let wideChecks = 0;
  for (const value of wide) {
    assert.equal(refundable(value), 0); refundChecks++;
    for (let small = 0; small < 256; small++) {
      assert.equal(step(value, small), -1); wideChecks++;
      assert.equal(step(small, value), -1); wideChecks++;
    }
    for (const other of wide) { assert.equal(step(value, other), -1); wideChecks++; }
  }
  assert.deepEqual({ admitted, rejected, wideChecks, refundChecks },
    { admitted: 6, rejected: 65530, wideChecks: 7905, refundChecks: 271 });
  console.log(`DRAIN_DOMAIN_PASS admitted=${admitted} rejected=${rejected} wide=${wideChecks} refund=${refundChecks}`);
});
