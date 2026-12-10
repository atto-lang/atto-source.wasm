import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTerminalDrainModule } from './fixtures/terminal-drain-module.mjs';
import {SupervisorStopLedger} from '../src/supervisor-stop-ledger.mjs';

const module = await loadTerminalDrainModule();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const wasm = await WebAssembly.instantiate(module);
// A host-only verifier is provided by the embedding runtime, never by guest code.
// This test verifier models independently observed worker-exit and allocator-release
// facts, not an actual OS/Worker API receipt or cryptographic attestation.
const issued = new WeakMap();
const consumed = new WeakSet();
const verifier = (id, receipt) => {
  const facts = issued.get(receipt);
  return !!facts && facts.actorId === id.actorId &&
    facts.incarnation === id.incarnation &&
    facts.workerExited === true && facts.resourcesReleased === true &&
    !consumed.has(receipt) && (consumed.add(receipt), true);
};
const make = (capacity=1) => new SupervisorStopLedger({
  supervisor:'root', group:'workers',capacity,
  terminalDrainInstance:wasm, physicalReceiptVerifier:verifier
});
function drain(ledger, child) {
  for(const event of [0,1,3,4]) assert.equal(ledger.terminal_drain_event(child,event),true);
}
function receipt(actorId,incarnation,workerExited=true,resourcesReleased=true) {
  const value=Object.freeze(Object.create(null));
  issued.set(value,{actorId,incarnation,workerExited,resourcesReleased});
  return value;
}
test('verified host receipt is required after drain; acknowledged STOP alone refunds',()=>{
  const ledger=make(), child=ledger.register({actorId:'a',incarnation:1});
  const good=receipt('a',1);
  assert.throws(()=>ledger.confirm_physical_reclamation(child,good),/drain/);
  assert.throws(()=>ledger.assert_physically_finalized(child),/receipt required/);
  drain(ledger,child);
  for(const bad of [receipt('a',1,false,true),receipt('a',1,true,false),
    receipt('a',2), receipt('b',1), Object.freeze({})])
    assert.throws(()=>ledger.confirm_physical_reclamation(child,bad),/not verified/);
  assert.throws(()=>ledger.register({actorId:'b',incarnation:1}),/capacity/);
  ledger.confirm_physical_reclamation(child,good);
  assert.equal(ledger.snapshot(child).phase,'finalized');
  assert.throws(()=>ledger.confirm_physical_reclamation(child,good),/drain/);
  const ticket=ledger.reserve_stop(child);
  ledger.claim_host_invocation(ticket);
  ledger.mark_applied(ticket);
  assert.throws(()=>ledger.register({actorId:'b',incarnation:1}),/capacity/);
  ledger.acknowledge_applied(ticket);
  assert.equal(ledger.snapshot(child).phase,'stopped');
  ledger.register({actorId:'b',incarnation:1});
});
test('failure and quarantine permanently retain charged capacity',()=>{
  for(const seq of [[0,2],[0,1,3,5]]) {
    const ledger=make(), child=ledger.register({actorId:'a',incarnation:1});
    for(const event of seq) assert.equal(ledger.terminal_drain_event(child,event),true);
    assert.equal(ledger.snapshot(child).phase,'quarantined');
    assert.throws(()=>ledger.confirm_physical_reclamation(child,receipt('a',1)));
    assert.throws(()=>ledger.register({actorId:'b',incarnation:1}),/capacity/);
  }
});
test('receipt cannot authorize another actor, generation or ledger',()=>{
  const first=make(2), second=make();
  const a=first.register({actorId:'a',incarnation:1});
  const b=first.register({actorId:'a',incarnation:2});
  const foreign=second.register({actorId:'a',incarnation:1});
  for(const [l,c] of [[first,a],[first,b],[second,foreign]]) drain(l,c);
  const evidence=receipt('a',1);
  const secondEvidence=receipt('a',1);
  assert.throws(()=>first.confirm_physical_reclamation(b,evidence),/not verified/);
  first.confirm_physical_reclamation(a,evidence);
  assert.throws(()=>second.confirm_physical_reclamation(foreign,evidence),/replayed|not verified/);
  // A different receipt is valid only for the matching physical generation.
  second.confirm_physical_reclamation(foreign,secondEvidence);
  // A verifier shared across ledgers must also own global replay protection.
  // This ledger-level set deliberately does not pretend to prevent cross-ledger
  // reuse; production verifier must enforce globally unique receipt consumption.
});
test('invalid verifier configuration fails closed',()=>{
  assert.throws(()=>new SupervisorStopLedger({
    supervisor:'root',group:'workers',physicalReceiptVerifier:verifier
  }),/requires terminal drain/);
  assert.throws(()=>new SupervisorStopLedger({
    supervisor:'root',group:'workers',terminalDrainInstance:wasm,physicalReceiptVerifier:'bad'
  }),/requires terminal drain/);
});
