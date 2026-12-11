import assert from 'node:assert/strict';
import { createMultiPoolReservationLedger as create } from '../src/multi-pool-reservation-ledger-v1.mjs';
// Independent list-based oracle. Each nested action commits before the outer request.
function model(caps, slots) {
  const live = new Map();
  const snapshot = () => caps.map((_,p) => [...live.values()].reduce((n,r) => n+(r[p]??0n),0n));
  return { snapshot, reserve(r) {
    if (r.every(x=>x===null)||r.some(x=>x!==null&&(typeof x!=='bigint'||x<0n||x>2n**64n-1n))) return null;
    const used=snapshot();
    if(live.size>=slots||r.some((v,p)=>(v??0n)+used[p]>caps[p])) return null;
    const key={};live.set(key,[...r]);return key;
  }, acknowledgeReclaim(r){return live.delete(r);} };
}
let cases=0, nestedCalls=0, thrown=0, accepted=0, denied=0;
for(const a of [0n,1n,2n,4n]) for(const b of [0n,1n,2n,4n])
for(const slots of [1,2,4]) for(const initial of [false,true])
for(const x of [0n,1n,3n,null]) for(const y of [0n,1n,3n,null])
for(const index of [0,1]) for(const action of ['reserve','release','replace','invalid','throw']) {
  const actual=create([a,b],slots), oracle=model([a,b],slots);
  const handles=[];
  function reserve(r) { const h=actual.reserve(r), e=oracle.reserve(r);assert.equal(h!==null,e!==null);assert.deepEqual(actual.snapshot(),oracle.snapshot());if(h!==null)handles.push([h,e]);return h; }
  function release(pair) {if(!pair)return;assert.equal(actual.acknowledgeReclaim(pair[0]),oracle.acknowledgeReclaim(pair[1]));assert.deepEqual(actual.snapshot(),oracle.snapshot());}
  if(initial)reserve([1n,1n]);
  const req=[x,y], staged=[x,y];
  let count=0;const marker=new Error('getter failure');
  Object.defineProperty(req,index,{get(){count++;nestedCalls++;
    if(action==='reserve'||action==='throw')reserve([2n,1n]);
    else if(action==='release')release(handles[0]);
    else if(action==='replace'){release(handles[0]);reserve([1n,2n]);}
    else reserve([-1n,0n]);
    if(action==='throw')throw marker;
    return staged[index];
  }});
  if(action==='throw'){assert.throws(()=>actual.reserve(req),e=>e===marker);thrown++;}
  else {const h=actual.reserve(req),e=oracle.reserve(staged);assert.equal(h!==null,e!==null);if(h!==null){accepted++;handles.push([h,e]);}else denied++;}
  assert.equal(count,1);assert.deepEqual(actual.snapshot(),oracle.snapshot());
  // Check live foreign authority, duplicate settlement and immutable snapshots.
  const foreign=create([1n,1n],1),f=foreign.reserve([1n,1n]);
  assert.equal(actual.acknowledgeReclaim(f),false);assert.deepEqual(foreign.snapshot(),[1n,1n]);
  const snap=actual.snapshot();assert(Object.isFrozen(snap));
  for(const pair of handles){release(pair);release(pair);}
  assert.deepEqual(actual.snapshot(),[0n,0n]);cases++;
}
// Distinct asynchronous callers; this is event-loop serialization, not threads.
let asyncCases=0,asyncAttempts=0,asyncGrants=0;
for(const n of [4,8,16,32]) for(const a of [0,1,8,32]) for(const b of [0,1,8,32]){
  const l=create([BigInt(8*a),BigInt(16*b)],16);
  const handles=await Promise.all(Array.from({length:n},()=>Promise.resolve().then(()=>l.reserve([8n,16n]))));
  const count=handles.filter(Boolean).length;assert.equal(count,Math.min(n,a,b,16));
  assert.deepEqual(l.snapshot(),[BigInt(8*count),BigInt(16*count)]);
  for(const r of handles.filter(Boolean))assert(l.acknowledgeReclaim(r));
  assert.deepEqual(l.snapshot(),[0n,0n]);
  const next=l.reserve([8n,16n]);for(const r of handles.filter(Boolean))assert.equal(l.acknowledgeReclaim(r),false);
  if(next)assert(l.acknowledgeReclaim(next));assert.deepEqual(l.snapshot(),[0n,0n]);
  asyncCases++;asyncAttempts+=n;asyncGrants+=count;
}
const max=2n**64n-1n,l=create([max,max],2),r=l.reserve([max,max]);assert(r);assert.equal(l.reserve([1n,null]),null);assert.equal(l.reserve([null,1n]),null);assert(l.acknowledgeReclaim(r));assert.deepEqual(l.snapshot(),[0n,0n]);
console.log(JSON.stringify({cases,nestedCalls,thrown,accepted,denied,asyncCases,asyncAttempts,asyncGrants,asyncDenied:asyncAttempts-asyncGrants,fullWidth:1}));
