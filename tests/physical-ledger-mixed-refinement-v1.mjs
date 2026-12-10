// Exhaustive bounded refinement against the real host ledger, not a guest compiler test.
import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as Ledger} from '../src/physical-reservation-ledger-v1.mjs';
const counts={admit:0,deny:0,refund:0,empty:0,replay:0,noReplay:0};
const ack=(l,r)=>r.kind==='object'?l.acknowledgeReclaim(r.value):l.acknowledgeReclaimToken(r.value);
for(let cap=0;cap<=4;cap++)for(let trace=0;trace<32768;trace++){
 const ledger=Ledger(BigInt(cap),2),foreign=Ledger(BigInt(cap),2);
 const model=[0n,0n],live=[null,null],retired=[null,null];let q=trace;
 for(let step=0;step<5;step++){
  const op=q%8;q=Math.floor(q/8);
  if(op<4){
   const size=BigInt(op%2+1),kind=op<2?'object':'token',i=model.indexOf(0n);
   const expected=i>=0&&size<=BigInt(cap)-model[0]-model[1];
   const value=kind==='object'?ledger.reserve(size):ledger.reserveToken(size);
   assert.equal(kind==='object'?value!==null:value!==0n,expected);
   if(expected){
    const r={kind,value};live[i]=r;model[i]=size;counts.admit++;
    assert.equal(ack(foreign,r),false);assert.equal(foreign.used,0n);
    assert.equal(kind==='object'?ledger.acknowledgeReclaimToken(value):ledger.acknowledgeReclaim(value),false);
   }else counts.deny++;
  }else if(op<6){
   const i=op-4;
   if(live[i]!==null){
    assert.equal(ack(ledger,live[i]),true);
    retired[i]=live[i];live[i]=null;model[i]=0n;counts.refund++;
   }else counts.empty++;
  }else{
   const i=op-6;
   if(retired[i]!==null){assert.equal(ack(ledger,retired[i]),false);counts.replay++;}
   else counts.noReplay++;
  }
  assert.equal(ledger.used,model[0]+model[1]);
  // Every step, including reissue and failed admission, preserves stale rejection.
  for(const old of retired)if(old!==null)assert.equal(ack(ledger,old),false);
  assert.equal(ledger.used,model[0]+model[1]);
 }
 for(const r of live)if(r!==null)assert.equal(ack(ledger,r),true);
 assert.equal(ledger.used,0n);
}
assert.deepEqual(counts,{admit:193692,deny:215908,refund:51214,empty:153586,replay:7562,noReplay:197238});
console.log('MIXED_LEDGER_REFINEMENT_PASS traces=163840 steps=819200 '+JSON.stringify(counts));
