import assert from 'node:assert/strict';
import { loadTerminalDrainModule } from './fixtures/terminal-drain-module.mjs';
const module = await loadTerminalDrainModule();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const {actor_terminal_drain_step: step, actor_terminal_drain_refundable: refundable} = (await WebAssembly.instantiate(module)).exports;
const next = [[1,-1,-1,-1,-1,-1],[-1,2,5,-1,-1,-1],[-1,-1,-1,3,-1,-1],[-1,-1,-1,-1,4,5],[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]];
const prefixes = [[],[0],[0,1],[0,1,3],[0,1,3,4],[0,2]];
let accepted = 0, pairs = 0;
for (let phase = 0; phase < 256; phase++) {
  if (phase < 6) {
    let actual = 0;
    for (const event of prefixes[phase]) actual = step(actual, event);
    assert.equal(actual, phase);
  }
  assert.equal(refundable(phase), Number(phase === 4));
  for (let event = 0; event < 256; event++) {
    const expected = phase < 6 && event < 6 ? next[phase][event] : -1;
    assert.equal(step(phase,event), expected, `phase=${phase} event=${event}`);
    accepted += Number(expected >= 0); pairs++;
  }
}
// Wider unsigned ABI: sampled high-bit values, not exhaustive u32 coverage.
const wide = [256,65535,65536,0x7fffffff,0x80000000,0xffffffff];
let wideChecks = 0;
for (const value of wide) {
  assert.equal(refundable(value),0);
  for (let byte=0;byte<256;byte++) {
    assert.equal(step(value,byte),-1);
    assert.equal(step(byte,value),-1);
    wideChecks += 2;
  }
}
assert.equal(accepted,6);
console.log(`PASS byte-domain pairs=${pairs} accepted=${accepted} rejected=${pairs-accepted} wide_pairs=${wideChecks}`);
