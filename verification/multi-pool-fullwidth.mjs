// Actual single-event-loop host ledger, driven by independent BigInt oracle.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMultiPoolReservationLedger as make} from '../src/multi-pool-reservation-ledger-v1.mjs';
const lines=readFileSync(0,'utf8').trimEnd().split('\n');
let histories=0,steps=0,i=0;
while(i<lines.length){
 const [type,...b]=lines[i++].split(' ');assert.equal(type,'B');assert.equal(b.length,2);
 const cap=b.map(BigInt),l=make(cap,2),foreign=make(cap,2),receipts=[];
 for(let k=0;k<32;k++){
  const t=lines[i++].split(' ');assert.equal(t.length,9);assert.equal(Number(t[1]),k);
  const mask=Number(t[2]),id=Number(t[5]),ok=Number(t[6]);assert(mask>=0&&mask<=3&&id>=0&&id<32&&(ok===0||ok===1));
  let actual;
  if(t[0]==='R'){const req=[3,4].map((j,p)=>mask&(1<<p)?BigInt(t[j]):null);receipts[k]=l.reserve(req);actual=receipts[k]!==null;}
  else{assert(['A','F'].includes(t[0]));actual=(t[0]==='A'?l:foreign).acknowledgeReclaim(receipts[id]);}
  assert.equal(actual,Boolean(ok));assert.deepEqual(l.snapshot(),[BigInt(t[7]),BigInt(t[8])]);assert.deepEqual(foreign.snapshot(),[0n,0n]);steps++;
 }
 histories++;
}
assert.equal(histories,2048);assert.equal(steps,65536);
console.log(`FULLWIDTH_LEDGER_PASS histories=${histories} steps=${steps}`);
