import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicalReservationLedger as create} from '../src/physical-reservation-ledger-v1.mjs';

test('primitive tickets cannot collide across duplicate module instances',async()=>{
 const duplicate=await import('../src/physical-reservation-ledger-v1.mjs?duplicate-ticket-issuer-test');
 const a=create(8n,1),b=duplicate.createPhysicalReservationLedger(8n,1);
 const ta=a.reserveToken(4n),tb=b.reserveToken(4n);
 assert.notEqual(ta,0n);assert.notEqual(tb,0n);assert.notEqual(ta,tb);
 assert.equal(a.acknowledgeReclaimToken(tb),false);
 assert.equal(b.acknowledgeReclaimToken(ta),false);
 assert.equal(a.acknowledgeReclaimToken(ta),true);
 assert.equal(b.acknowledgeReclaimToken(tb),true);
});

test('primitive tickets are unique across live ledgers and preserve object isolation',()=>{
 const a=create(8n,1),b=create(8n,1);
 const ta=a.reserveToken(4n),tb=b.reserveToken(4n);
 assert.notEqual(ta,tb);assert.equal(a.acknowledgeReclaimToken(tb),false);
 assert.equal(b.acknowledgeReclaimToken(ta),false);
 const mixed=create(8n,1),receipt=mixed.reserve(4n);
 assert.ok(receipt);assert.equal(mixed.reserveToken(4n),0n);
 assert.equal(mixed.acknowledgeReclaim(receipt),true);
 const token=mixed.reserveToken(4n);assert.notEqual(token,0n);
 assert.equal(mixed.reserve(4n),null);assert.equal(mixed.acknowledgeReclaimToken(token),true);
});

test('ticket refund is single-use, foreign-safe, and full-width',()=>{
 const max=(1n<<64n)-1n,a=create(max,2),b=create(max,2);
 const token=a.reserveToken(max),peer=b.reserveToken(1n);
 assert.notEqual(token,0n);assert.notEqual(peer,0n);
 assert.equal(a.acknowledgeReclaimToken(peer),false);assert.equal(b.acknowledgeReclaimToken(token),false);
 assert.equal(a.reserveToken(1n),0n);assert.equal(a.acknowledgeReclaimToken(token),true);
 assert.equal(a.acknowledgeReclaimToken(token),false);const next=a.reserveToken(1n);
 assert.notEqual(next,0n);assert.notEqual(next,token);assert.equal(a.acknowledgeReclaimToken(next),true);
});
