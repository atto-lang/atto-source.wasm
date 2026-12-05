import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as create} from '../src/physical-reservation-ledger-v1.mjs';

test('primitive tickets are globally unique across live ledgers',()=>{
 const a=create(8n,1),b=create(8n,1);
 const ta=a.reserveToken(4n),tb=b.reserveToken(4n);
 assert.notEqual(ta,0n);assert.notEqual(tb,0n);assert.notEqual(ta,tb);
 assert.equal(a.acknowledgeReclaimToken(tb),false);
 assert.equal(b.acknowledgeReclaimToken(ta),false);
 assert.equal(a.used,4n);assert.equal(b.used,4n);
 assert.equal(a.acknowledgeReclaimToken(ta),true);
 assert.equal(b.acknowledgeReclaimToken(tb),true);
 assert.equal(a.acknowledgeReclaimToken(ta),false);
 assert.equal(b.acknowledgeReclaimToken(tb),false);
 assert.equal(a.used,0n);assert.equal(b.used,0n);
});

test('object receipts and primitive tokens never alias slots',()=>{
 const l=create(12n,1),objectReceipt=l.reserve(4n);
 assert.ok(objectReceipt);assert.equal(l.reserveToken(4n),0n);
 assert.equal(l.used,4n);assert.equal(l.acknowledgeReclaim(objectReceipt),true);
 const token=l.reserveToken(4n);assert.notEqual(token,0n);
 assert.equal(l.reserve(4n),null);assert.equal(l.used,4n);
 assert.equal(l.acknowledgeReclaimToken(token),true);assert.equal(l.used,0n);
});

test('ticket refund is single-use, foreign-safe, and full-width',()=>{
 const max=(1n<<64n)-1n,a=create(max,2),b=create(max,2);
 const token=a.reserveToken(max);assert.notEqual(token,0n);
 const peer=b.reserveToken(1n);assert.notEqual(peer,0n);
 assert.equal(a.acknowledgeReclaimToken(peer),false);
 assert.equal(b.acknowledgeReclaimToken(token),false);
 assert.equal(a.reserveToken(1n),0n);
 assert.equal(a.acknowledgeReclaimToken(token),true);
 assert.equal(a.acknowledgeReclaimToken(token),false);
 const next=a.reserveToken(1n);assert.notEqual(next,0n);assert.notEqual(next,token);
 assert.equal(a.acknowledgeReclaimToken(next),true);
 assert.equal(a.used,0n);assert.equal(b.used,1n);
});
