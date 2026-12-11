import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const source = fileURLToPath(new URL('../runtime/actor_terminal_drain.c', import.meta.url));
const words = [[0, 1, 3, 4], [0, 1, 3, 5], [0, 2]];
const phases = new Map([['', 0], ['0', 1], ['0,1', 2], ['0,1,3', 3],
  ['0,1,3,4', 4], ['0,1,3,5', 5], ['0,2', 5]]);
const domain = [0, 1, 2, 3, 4, 5, 255];

for (const opt of ['-O0', '-O2']) {
  test(`Wasm terminal drain legal-prefix histories ${opt}`, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'atto-drain-history-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const out = join(dir, 'drain.wasm');
    const r = spawnSync('clang', ['--target=wasm32-unknown-unknown', '-std=c17',
      '-Wall', '-Wextra', '-Werror', opt, '-nostdlib', '-Wl,--no-entry',
      '-Wl,--export=actor_terminal_drain_step', '-Wl,--export=actor_terminal_drain_refundable',
      source, '-o', out], { encoding: 'utf8' });
    assert.ifError(r.error);
    assert.equal(r.status, 0, r.stderr || r.signal);
    const module = await WebAssembly.compile(readFileSync(out));
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    const { actor_terminal_drain_step: step, actor_terminal_drain_refundable: refundable } =
      (await WebAssembly.instantiate(module)).exports;
    let histories = 0, steps = 0, terminal = 0, refunds = 0;
    for (let length = 0; length <= 7; length++) {
      for (let n = 0; n < domain.length ** length; n++) {
        let code = n, phase = 0;
        const prefix = [];
        for (let i = 0; i < length; i++) {
          const event = domain[code % domain.length];
          code = Math.floor(code / domain.length);
          const candidate = [...prefix, event];
          const admit = words.some(word => candidate.length <= word.length &&
            candidate.every((value, j) => value === word[j]));
          const actual = step(phase, event);
          assert.equal(actual !== -1, admit);
          if (admit) {
            prefix.push(event);
            phase = actual;
          }
          assert.equal(phase, phases.get(prefix.join(',')));
          assert.equal(refundable(phase), Number(prefix.join(',') === '0,1,3,4'));
          steps++;
        }
        histories++;
        terminal += Number(phase === 4 || phase === 5);
        refunds += refundable(phase);
      }
    }
    assert.deepEqual([histories, steps, terminal, refunds], [960800, 6565468, 208149, 7422]);
    console.log(`PASS WASM_DRAIN_HISTORY ${opt} histories=${histories} steps=${steps} terminal=${terminal} refunds=${refunds}`);
  });
}
