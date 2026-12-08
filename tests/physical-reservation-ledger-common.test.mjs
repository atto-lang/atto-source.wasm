import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as Ledger} from '../src/physical-reservation-ledger-v1.mjs';
const MAX=(1n<<64n)-1n,CAPS=[0n,3n,7n,8n,MAX],SIZES=[3n,5n,MAX];
let steps=0,admissions=0,refunds=0,denied=0,foreign=0,stale=0;
for(const cap of CAPS)for(let trace=0;trace<32768;trace++){
 const l=Ledger(cap,2),peer=Ledger(1n,1),outsider=peer.reserve(1n);
 let last=null,code=trace;
 const ids=[null,null,null],charges=[0n,0n,0n];
 for(let depth=0;depth<5;depth++){
  const op=code%8;code=Math.floor(code/8);
  const total=charges.reduce((a,b)=>a+b,0n),live=ids.filter(r=>r!==null).length,free=ids.indexOf(null);
  if(op<3){
   const size=SIZES[op],ok=live<2&&total+size<=cap,r=l.reserve(size);assert.equal(r!==null,ok);
   if(ok){assert.ok(free>=0&&r!==last&&r!==outsider);ids[free]=r;charges[free]=size;admissions++;}else denied++;
  }else if(op<6){
   const i=op-3,ok=ids[i]!==null;assert.equal(l.acknowledgeReclaim(ids[i]),ok);
   if(ok){last=ids[i];ids[i]=null;charges[i]=0n;refunds++;}else denied++;
  }else{
   const r=op===6||last===null?outsider:last;assert.equal(l.acknowledgeReclaim(r),false);denied++;
   if(r===outsider)foreign++;else stale++;
  }
  assert.equal(l.used,charges.reduce((a,b)=>a+b,0n));assert.equal(peer.used,1n);steps++;
 }
 for(const r of ids)if(r!==null)assert.equal(l.acknowledgeReclaim(r),true);
 assert.equal(l.used,0n);assert.equal(peer.acknowledgeReclaim(outsider),true);
}
assert.equal(steps,819200);assert.equal(admissions+refunds+denied,steps);
const l=Ledger(MAX,2),a=l.reserve(1n<<63n),b=l.reserve((1n<<63n)-1n);
assert.ok(a&&b);assert.equal(l.used,MAX);assert.equal(l.reserve(1n),null);
assert.equal(l.acknowledgeReclaim(a),true);assert.equal(l.used,(1n<<63n)-1n);assert.equal(l.acknowledgeReclaim(a),false);
assert.equal(l.acknowledgeReclaim(b),true);assert.equal(l.used,0n);assert.throws(()=>l.reserve(0n),RangeError);
console.log(`LEDGER_ORACLE_PASS traces=163840 steps=${steps} admissions=${admissions} refunds=${refunds} denied=${denied} foreign=${foreign} stale=${stale}`);
