import assert from 'node:assert/strict';
import {createMultiPoolReservationLedger as make} from '../src/multi-pool-reservation-ledger-v1.mjs';

// Host event-loop only. Enumerate reentry at either pool, including capacity
// and slot exhaustion after a callback, late malformed input and throwing getters.
let cases=0;
for(let first=0;first<=3;first++)for(let second=0;second<=5;second++)
for(let getter=0;getter<2;getter++)for(let capacity=1;capacity<=2;capacity++)
for(const mode of ['valid','invalid','throws']){
 const l=make([3n,5n],capacity), req=[3n,5n];
 let nested=null, calls=0;
 Object.defineProperty(req,getter,{get(){
   calls++;
   nested=l.reserve([BigInt(first),BigInt(second)]);
   assert(nested);
   if(mode==='throws')throw Error('getter failure');
   if(mode==='invalid')return -1n;
   return getter===0?3n:5n;
 }});
 let outer=null;
 if(mode==='throws')assert.throws(()=>l.reserve(req),/getter failure/);
 else outer=l.reserve(req);
 assert.equal(calls,1);
 const expectedOuter=mode==='valid'&&capacity===2&&first===0&&second===0;
 assert.equal(outer!==null,expectedOuter);
 assert.deepEqual(l.snapshot(),expectedOuter?[3n,5n]:[BigInt(first),BigInt(second)]);
 if(outer){assert(l.acknowledgeReclaim(outer));assert(!l.acknowledgeReclaim(outer));}
 assert(l.acknowledgeReclaim(nested));assert(!l.acknowledgeReclaim(nested));
 assert.deepEqual(l.snapshot(),[0n,0n]);
 const successor=l.reserve([3n,5n]);assert(successor);
 assert(!l.acknowledgeReclaim(nested));assert.deepEqual(l.snapshot(),[3n,5n]);
 assert(l.acknowledgeReclaim(successor));assert.deepEqual(l.snapshot(),[0n,0n]);
 cases++;
}
assert.equal(cases,288);
console.log('MULTIPOOL_REENTRY_ATOMICITY_PASS cases='+cases);
