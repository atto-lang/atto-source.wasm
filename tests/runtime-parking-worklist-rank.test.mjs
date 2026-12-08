import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inferParking} from '../src/runtime-parking-effects.mjs';

// Test-only instrumentation of the actual worklist: changes in its shape must
// fail closed and trigger a review of the ranking argument. No production hooks.
const source = await readFile(new URL('../src/runtime-parking-effects.mjs', import.meta.url), 'utf8');
function replaceOnce(text, old, replacement) {
  assert.equal(text.split(old).length, 2, `instrumentation anchor: ${old}`);
  return text.replace(old, replacement);
}
async function instrument(mutant = false) {
  let text = replaceOnce(source, 'export function inferParking(nodes) {',
    'export function inferParking(nodes) { let pops=0;');
  text = replaceOnce(text, 'for(let pos=0;pos<work.length;pos++){',
    `for(let pos=0;pos<work.length;pos++){\n      if(++pops>4*n) throw new Error('worklist rank exceeded');`);
  text = replaceOnce(text, 'return rows;', 'return {rows,pops,enqueues:work.length};');
  if (mutant) text = replaceOnce(text, 'work.push(caller);',
    'work.push(caller,caller,caller,caller,caller,caller,caller,caller,caller);');
  return (await import('data:text/javascript;base64,' + Buffer.from(text).toString('base64'))).inferParking;
}

test('actual worklist obeys 4n pop bound and preserves closure', async () => {
  const measured = await instrument();
  let graphs=0, rows=0, maxPops=0;
  function verify(nodes) {
    const {rows:actual,pops,enqueues} = measured(nodes);
    assert.deepEqual(actual,inferParking(nodes));
    assert.equal(pops,enqueues);
    assert.ok(pops>=nodes.length && pops<=4*nodes.length);
    graphs++; rows+=nodes.length; maxPops=Math.max(maxPops,pops);
  }
  verify([]);
  // Every directed three-node topology and every assignment of three effect bits.
  for(let graph=0;graph<512;graph++) {
    const calls=Array.from({length:3},(_,i)=>[0,1,2].filter(j=>graph&(1<<(3*i+j))));
    for(let seed=0;seed<512;seed++) verify(calls.map((edges,i)=>({direct:(seed>>(3*i))&7,calls:edges})));
  }
  // Exact supported graph/edge budget; duplicate edges, cycles and unknown calls.
  for(const n of [1,2,3,16,64,1024]) {
    const nodes=Array.from({length:n},(_,i)=>({direct:i===n-1?7:0,
      calls:Array.from({length:Math.min(1024,Math.floor(16384/n))},(_,j)=>j===0&&i===n-1?null:(i+1)%n)}));
    verify(nodes);
  }
  assert.equal(graphs,262151);
  assert.equal(rows,787542);
  const broken=await instrument(true);
  assert.throws(()=>broken([{direct:0,calls:[1]},{direct:7,calls:[0]}]),/worklist rank exceeded/);
  console.log(JSON.stringify({graphs,rows,maxPops,mutationControls:1}));
});
