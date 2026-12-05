// Bounded transfer oracle plus real Node host primitive/ledger witness.
// Not a guest API, production transfer broker, or proof of physical reclamation.
// Run: node --test formal/transfer-credit-detachment-reference.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as ledger} from '../src/physical-reservation-ledger-v1.mjs';

const transfer=(s,accept)=>s.owner!=='sender'||s.borrowed||!accept?s:
  {owner:'receiver',borrowed:false,senderBytes:0,receiverBytes:s.senderBytes};
function verify(candidate){
  let cases=0;
  for(const size of [1,2,4])for(const borrowed of [true,false])for(const accept of [true,false]){
    const s=Object.freeze({owner:'sender',borrowed,senderBytes:size,receiverBytes:0});
    const t=candidate(s,accept),allowed=!borrowed&&accept;
    assert.equal(t.senderBytes+t.receiverBytes,size);
    assert.equal(t.owner,allowed?'receiver':'sender');
    assert.equal(t.senderBytes,allowed?0:size);
    assert.equal(t.receiverBytes,allowed?size:0);
    if(!allowed)assert.equal(t,s);
    else assert.deepEqual(candidate(t,true),t);
    cases++;
  }
  return cases;
}
test('bounded transfer reference rejects nonvacuous mutations',()=>{
  assert.equal(verify(transfer),12);
  const mutants=[
    (s,a)=>s.owner==='sender'&&a?transfer({...s,borrowed:false},a):s,
    (s,a)=>s.owner==='sender'?transfer(s,true):s,
    (s,a)=>{const t=transfer(s,a);return t===s?t:{...t,senderBytes:s.senderBytes};},
    (s,a)=>s.owner==='receiver'?{...s,receiverBytes:0}:transfer(s,a)
  ];
  for(const mutant of mutants)assert.throws(()=>verify(mutant),assert.AssertionError);
});
test('real ArrayBuffer transfer and actual host ledger credit rollback',()=>{
  for(const size of [1,2,4]){
    const sender=ledger(BigInt(size),1),receiver=ledger(BigInt(size),1);
    const s=sender.reserve(BigInt(size));
    assert.ok(s);
    const buffer=new ArrayBuffer(size), view=new Uint8Array(buffer);
    view.fill(23);
    const blocked=receiver.reserve(BigInt(size));
    assert.ok(blocked);
    assert.equal(receiver.reserve(BigInt(size)),null);
    // Reservation denial performs no transfer. The witness, not the ledger,
    // chooses the publication protocol; the buffer remains usable.
    assert.equal(buffer.byteLength,size);
    assert.equal(sender.used,BigInt(size));
    assert.equal(receiver.acknowledgeReclaim(blocked),true);
    const reserved=receiver.reserve(BigInt(size));
    // A clone failure must not detach the source or consume sender credit.
    assert.throws(()=>structuredClone({buffer,uncloneable:()=>{}},{transfer:[buffer]}),{name:'DataCloneError'});
    assert.equal(buffer.byteLength,size);
    assert.equal(view[0],23);
    assert.equal(receiver.acknowledgeReclaim(reserved),true);
    assert.equal(receiver.used,0n);
    assert.equal(sender.used,BigInt(size));
    const r=receiver.reserve(BigInt(size));
    const received=structuredClone(buffer,{transfer:[buffer]});
    assert.equal(buffer.byteLength,0);
    assert.equal(view.byteLength,0);
    assert.deepEqual([...new Uint8Array(received)],Array(size).fill(23));
    // Until explicit ownership settlement, neither ledger releases credit.
    assert.equal(sender.used,BigInt(size));
    assert.equal(receiver.used,BigInt(size));
    assert.equal(sender.acknowledgeReclaim(r),false);
    assert.equal(receiver.acknowledgeReclaim(s),false);
    assert.equal(sender.acknowledgeReclaim(s),true);
    assert.equal(sender.acknowledgeReclaim(s),false);
    assert.equal(sender.used,0n);
    assert.equal(receiver.used,BigInt(size));
    assert.equal(receiver.reserve(1n),null);
    // Explicit release is accounting evidence, not a GC/reclamation claim.
    assert.equal(receiver.acknowledgeReclaim(r),true);
    const fresh=receiver.reserve(BigInt(size));
    assert.ok(fresh);
    assert.equal(receiver.acknowledgeReclaim(r),false);
    assert.equal(receiver.used,BigInt(size));
    assert.equal(receiver.acknowledgeReclaim(fresh),true);
    assert.equal(receiver.used,0n);
  }
});
