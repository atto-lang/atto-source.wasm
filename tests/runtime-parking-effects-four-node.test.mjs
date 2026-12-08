import test from 'node:test';
import assert from 'node:assert/strict';
import {inferParking} from '../src/runtime-parking-effects.mjs';

// All directed four-node graphs, including cycles and self edges. Each run
// assigns three independent seed masks; every bit sees every mask once.
// This is exhaustive per bit, not exhaustive over all mixed-bit assignments.
test('four-callable per-bit closure and edge-order invariance', () => {
  let checked = 0, reversedChecked = 0, oneHopCounterexamples = 0;
  for (let graph = 0; graph < 65536; graph++) {
    const reach = Array.from({length: 4}, (_, i) => ((graph >> (4 * i)) & 15) | (1 << i));
    const calls = reach.map((_, i) => [0, 1, 2, 3].filter(j => graph & (1 << (4 * i + j))));
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < 4; i++) {
        if (reach[i] & (1 << k)) reach[i] |= reach[k];
      }
    }
    for (let seed = 0; seed < 16; seed++) {
      const masks = [seed, (seed + 5) & 15, (seed + 11) & 15];
      const nodes = calls.map((edges, i) => ({direct: masks.reduce((bits, mask, bit) =>
        bits | (((mask >> i) & 1) << bit), 0), calls: edges}));
      const actual = inferParking(nodes);
      const reversed = inferParking(nodes.map(n => ({direct: n.direct, calls: [...n.calls].reverse()})));
      for (let root = 0; root < 4; root++) {
        const expected = masks.reduce((bits, mask, bit) =>
          bits | (Number((mask & reach[root]) !== 0) << bit), 0);
        const directReach = ((graph >> (4 * root)) & 15) | (1 << root);
        const oneHop = masks.reduce((bits, mask, bit) =>
          bits | (Number((mask & directReach) !== 0) << bit), 0);
        assert.equal(actual[root], expected, `graph=${graph} seed=${seed} root=${root}`);
        assert.equal(reversed[root], expected, `reversed graph=${graph} seed=${seed} root=${root}`);
        oneHopCounterexamples += Number(oneHop !== expected);
        checked++;
        reversedChecked++;
      }
    }
  }
  assert.equal(checked, 4194304);
  assert.equal(reversedChecked, checked);
  assert.ok(oneHopCounterexamples > 0);
  console.log(JSON.stringify({checked, reversedChecked, oneHopCounterexamples}));
});
