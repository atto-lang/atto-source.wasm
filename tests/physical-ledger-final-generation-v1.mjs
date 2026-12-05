// Boundary-only instrumentation: change the single fresh-slot initializer,
// never the admission or refund implementation. Also exercise the unmodified
// public module. No production export, generation setter, or receipt forge.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createPhysicalReservationLedger as actual} from '../src/physical-reservation-ledger-v1.mjs';
const bytes=readFileSync(new URL('../src/physical-reservation-ledger-v1.mjs',import.meta.url));
assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'c55a5d8698819245a3f537dbdd890b9fc68bc453');
const source=bytes.toString('utf8'),anchor='generation:1n,charge:0n,receipt:null';
assert.equal(source.split(anchor).length,2);
const seeded=source.replace(anchor,'generation:MAX-1n,charge:0n,receipt:null');
const {createPhysicalReservationLedger: boundary}=await import('data:text/javascript;base64,'+Buffer.from(seeded).toString('base64'));
const MAX=(1n<<64n)-1n;
let rounds=0;
for(const [factory,retired] of [[actual,false],[boundary,true]]){
 for(let order=0;order<2;order++){
  for(let round=0;round<128;round++){
   const l=factory(MAX,2),peer=factory(MAX,1);
   const a=l.reserve(1n<<63n),b=l.reserve((1n<<63n)-1n);
   const outsider=peer.reserve(MAX);
   assert.ok(a&&b&&outsider);assert.equal(l.used,MAX);
   assert.equal(l.reserve(1n),null);
   const [first,second]=order?[b,a]:[a,b];
   assert.equal(l.acknowledgeReclaim(outsider),false);
   assert.equal(peer.acknowledgeReclaim(first),false);
   assert.equal(l.acknowledgeReclaim(first),true);
   assert.equal(l.acknowledgeReclaim(first),false);
   assert.equal(l.used,order?1n<<63n:(1n<<63n)-1n);
   assert.equal(l.acknowledgeReclaim(second),true);
   assert.equal(l.acknowledgeReclaim(second),false);
   assert.equal(l.used,0n);
   assert.equal(peer.used,MAX);
   assert.equal(peer.acknowledgeReclaim(outsider),true);
   const successor=l.reserve(1n);
   if(retired)assert.equal(successor,null);
   else {
    assert.ok(successor);
    assert.equal(l.acknowledgeReclaim(first),false);
    assert.equal(l.used,1n);
    assert.equal(l.acknowledgeReclaim(successor),true);
   }
   assert.equal(l.used,0n);
   rounds++;
  }
 }
}
assert.equal(rounds,512);
console.log('LEDGER_FINAL_GENERATION_PASS actual_rounds=256 instrumented_rounds=256');
