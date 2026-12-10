import assert from 'node:assert/strict';
import { loadTerminalDrainModule } from './fixtures/terminal-drain-module.mjs';
const module = await loadTerminalDrainModule();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const { actor_terminal_drain_step: step, actor_terminal_drain_refundable: refundable } = (await WebAssembly.instantiate(module)).exports;
const table = [[1,-1,-1,-1,-1,-1],[-1,2,5,-1,-1,-1],[-1,-1,-1,3,-1,-1],[-1,-1,-1,-1,4,5],[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]];
let checks = 0;
for (let history = 0; history < 279936; history++) {
  let code = history, state = 0, actual = 0;
  for (let n = 0; n < 7; n++, code = Math.floor(code / 6)) {
    const event = code % 6, expected = table[state][event];
    const result = step(actual, event);
    assert.equal(result, expected); checks++;
    if (expected >= 0) state = expected;
    if (result >= 0) actual = result;
    assert.equal(actual, state); checks++;
    assert.equal(refundable(actual), Number(state === 4)); checks++;
    assert.equal(step(actual, 255), -1); checks++;
  }
}
let invalid = 0;
for (const phase of [6, 7, 255, 65535, 0x80000000, 0xffffffff]) {
  assert.equal(refundable(phase), 0); invalid++;
  for (let event = 0; event < 6; event++) { assert.equal(step(phase, event), -1); invalid++; }
}
// Fixed point: history milestones ensure refund is unreachable without all prerequisites.
const queue = [[0, 0]], visited = new Set(); let edges = 0;
while (queue.length) {
  const [phase, seen] = queue.pop(), key = `${phase}:${seen}`;
  if (visited.has(key)) continue;
  visited.add(key);
  for (let e = 0; e < 6; e++) {
    const result = step(phase, e);
    const next = result < 0 ? phase : result, mask = result < 0 ? seen : seen | (1 << e);
    assert.equal(result, table[phase][e]);
    assert.ok(!refundable(next) || (mask & 27) === 27);
    assert.ok((mask & 36) === 0 || !refundable(next));
    queue.push([next, mask]); edges++;
  }
}
console.log(`PASS WASM_TERMINAL_DRAIN histories=279936 transitions=1959552 checks=${checks} invalid=${invalid} reachable=${visited.size} edges=${edges}`);
