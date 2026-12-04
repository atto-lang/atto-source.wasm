import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as Ledger} from '../src/physical-reservation-ledger-v1.mjs';
let admits=0,denies=0,refunds=0,empty=0;
for(let cap=0;cap<=8;cap++)for(let trace=0;trace<3125;trace++){
 const l=Ledger(BigInt(cap),2),foreign=Ledger(BigInt(cap),2);
 const slots=[null,null],model=[0n,0n];let q=trace;
 for(let j=0;j<5;j++){
  const op=q%5;q=Math.floor(q/5);
  if(op<3){
   const n=1n<<BigInt(op),i=model.indexOf(0n);
   const expected=i>=0&&n<=BigInt(cap)-model[0]-model[1],r=l.reserve(n);
   assert.equal(r!==null,expected);
   if(expected){assert.equal(foreign.acknowledgeReclaim(r),false);assert.equal(foreign.used,0n);slots[i]=r;model[i]=n;admits++;}else denies++;
  }else{
   const i=op-3;
   if(slots[i]!==null){assert.equal(l.acknowledgeReclaim(slots[i]),true);assert.equal(l.acknowledgeReclaim(slots[i]),false);slots[i]=null;model[i]=0n;refunds++;}
   else{assert.equal(model[i],0n);empty++;}
  }
  assert.equal(l.used,model[0]+model[1]);
 }
 for(const r of slots)if(r!==null)assert.equal(l.acknowledgeReclaim(r),true);
 assert.equal(l.used,0n);
}
assert.deepEqual([admits,denies,refunds,empty],[43613,40762,16651,39599]);
console.log('COMMON_LEDGER_PASS traces=28125 steps=140625 admits=43613 denies=40762 refunds=16651 empty=39599');
