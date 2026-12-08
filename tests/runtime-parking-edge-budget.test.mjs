import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {inferParking} from '../src/runtime-parking-effects.mjs';

// Test-only instrumentation. Per-callable initial enqueue plus at most three
// bit-growth requeues bounds visits to each reverse edge, even duplicate edges.
const source=await readFile(new URL('../src/runtime-parking-effects.mjs',import.meta.url),'utf8');
function once(s,a,b){assert.equal(s.split(a).length,2,`changed anchor: ${a}`);return s.replace(a,b);}
async function measured(mutant=false){
  let s=once(source,'let edges=0;','let edges=0, scans=0; const visits=new Uint32Array(n);');
  s=once(s,'const callee=work[pos];queued[callee]=0;',
    'const callee=work[pos];queued[callee]=0; if(++visits[callee]>4) throw Error("per-node visit bound");');
  s=once(s,'for(const caller of reverse[callee]){',
    'for(const caller of reverse[callee]){ if(++scans>4*edges) throw Error("edge scan bound");');
  s=once(s,'return rows;','return {rows,scans,visits};');
  if(mutant)s=once(s,'reverse[target].push(i);','reverse[target].push(i,i,i,i,i);');
  return (await import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'))).inferParking;
}
// Independent forward reachability oracle, including null targets.
function oracle(nodes){
  return Uint8Array.from(nodes,(_,root)=>{
    const seen=new Set(), stack=[root];let bits=0;
    while(stack.length){const i=stack.pop();if(seen.has(i))continue;seen.add(i);
      bits|=nodes[i].direct;for(const j of nodes[i].calls){if(j===null)bits|=4;else stack.push(j);}}
    return bits;
  });
}
test('actual parking edge scans respect per-node and edge budgets',async()=>{
  const run=await measured();let graphs=0,rows=0,totalScans=0,maxScans=0,maxVisits=0;
  function verify(nodes){
    const a=run(nodes), expected=oracle(nodes);
    assert.deepEqual(a.rows,expected);assert.deepEqual(inferParking(nodes),expected);
    const incoming=new Uint32Array(nodes.length);let resolved=0;
    for(const node of nodes)for(const target of node.calls)if(target!==null){incoming[target]++;resolved++;}
    let predicted=0;
    for(let i=0;i<nodes.length;i++){
      assert.ok(a.visits[i]>=1&&a.visits[i]<=4);predicted+=incoming[i]*a.visits[i];
      maxVisits=Math.max(maxVisits,a.visits[i]);
    }
    assert.equal(a.scans,predicted);assert.ok(a.scans<=4*resolved);
    graphs++;rows+=nodes.length;totalScans+=a.scans;maxScans=Math.max(maxScans,a.scans);
  }
  verify([]);
  // Every three-node graph, all mixed three-bit seeds, plus unresolved edges.
  for(let g=0;g<512;g++){
    const calls=Array.from({length:3},(_,i)=>[0,1,2].filter(j=>g&(1<<(3*i+j))));
    for(let seed=0;seed<512;seed++)verify(calls.map((c,i)=>({calls:c,direct:(seed>>(3*i))&7})));
    for(let mask=0;mask<8;mask++)verify(calls.map((c,i)=>({calls:mask&(1<<i)?[...c,null]:c,direct:0})));
  }
  // Boundary graphs use exactly 16384 edges and 1024 callables. Different
  // seed placements exercise cyclic and fan-in shapes, duplicates and nulls.
  for(const shape of ['cycle','fan-in','mixed']){
    const nodes=Array.from({length:1024},(_,i)=>({direct:i%257===0?1<<(i%3):0,
      calls:Array.from({length:16},(_,j)=>shape==='cycle'?(i+1)%1024:
        shape==='fan-in'?1023: j===15&&i%7===0?null:(i+j*67+1)%1024)}));
    verify(nodes);
  }
  const broken=await measured(true);
  assert.throws(()=>broken([{direct:0,calls:[0]}]),/edge scan bound/);
  assert.equal(graphs,266244);assert.equal(rows,801792);assert.ok(maxVisits>1&&maxScans>16384);
  console.log(JSON.stringify({graphs,rows,totalScans,maxScans,maxVisits,mutationControls:1}));
});
