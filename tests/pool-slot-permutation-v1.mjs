import assert from 'node:assert/strict';
import {createMultiPoolReservationLedger as make} from '../src/multi-pool-reservation-ledger-v1.mjs';
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
let cases=0,denied=0,stale=0,foreignCount=0;
for(let slots=1;slots<=3;slots++)for(const order of orders)for(let mask=0;mask<64;mask++){
 const amounts=[0,1,2].map(i=>BigInt((mask>>(2*i))&3));
 const l=make([2n,2n,2n],slots),foreign=make([2n,2n,2n],slots);
 const handles=[null,null,null],expected=[0n,0n,0n];let occupied=0;
 for(const i of order){
  const req=[null,null,null];req[i]=amounts[i];
  const fit=amounts[i]<=2n&&occupied<slots;
  handles[i]=l.reserve(req);assert.equal(handles[i]!==null,fit);
  if(fit){occupied++;expected[i]=amounts[i];assert.equal(foreign.acknowledgeReclaim(handles[i]),false);foreignCount++;}
  else denied++;
  assert.deepEqual(l.snapshot(),expected);assert.deepEqual(foreign.snapshot(),[0n,0n,0n]);
 }
 for(const i of [...order].reverse())if(handles[i]!==null){
  assert.equal(l.acknowledgeReclaim(handles[i]),true);expected[i]=0n;assert.deepEqual(l.snapshot(),expected);
 }
 const next=l.reserve([2n,2n,2n]);assert(next);
 for(const h of handles)if(h!==null){assert.equal(l.acknowledgeReclaim(h),false);stale++;assert.deepEqual(l.snapshot(),[2n,2n,2n]);}
 assert.equal(l.acknowledgeReclaim(next),true);assert.deepEqual(l.snapshot(),[0n,0n,0n]);cases++;
}
assert.equal(cases,1152);assert(denied>0&&stale>0&&foreignCount===stale);
console.log('POOL_SLOT_PERMUTATION_PASS cases='+cases+' denied='+denied+' stale='+stale+' foreign='+foreignCount);
