import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as Ledger} from '../src/physical-reservation-ledger-v1.mjs';
const h=1n<<63n,m=(1n<<64n)-1n,v=[0n,1n,2n,h-1n,h,h+1n,m-1n,m];
let cases=0,admit=0,deny=0;
for(const cap of v)for(const a of v.slice(1))for(const b of v.slice(1))for(let order=0;order<2;order++){
 const l=Ledger(cap,2),sizes=[a,b],receipts=[null,null];let used=0n;
 for(let i=0;i<2;i++){
  const n=sizes[i],expected=used+n<=cap,r=l.reserve(n);
  assert.equal(r!==null,expected);
  if(r!==null){used+=n;receipts[i]=r;admit++;}else deny++;
  assert.equal(l.used,used);
 }
 for(const i of [order,1-order])if(receipts[i]!==null){
  assert.equal(l.acknowledgeReclaim(receipts[i]),true);used-=sizes[i];
  assert.equal(l.acknowledgeReclaim(receipts[i]),false);assert.equal(l.used,used);
 }
 assert.equal(l.used,0n);cases++;
}
assert.deepEqual([cases,admit,deny],[784,622,946]);
console.log('LEDGER_U64_PASS cases=784 admits=622 denies=946');
