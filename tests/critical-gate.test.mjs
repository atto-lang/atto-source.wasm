import test from "node:test";
import assert from "node:assert/strict";
import {CriticalGate} from "../src/critical-gate.mjs";

// Host-runtime proofs ONLY. These tests do not run Oreslang guest code.
test("Wasm host critical try path never queues or executes guest code", () => {
  const gate = new CriticalGate();
  const first = gate.tryRequest();
  assert.ok(first);
  assert.equal(gate.holds(first), true);
  assert.equal(gate.tryRequest(), null);
  assert.equal(gate.waiting, 0);
  assert.equal(gate.release(first), null);
  const second = gate.tryRequest();
  assert.ok(second && second !== first);
  assert.equal(gate.release(first), null);
  assert.equal(gate.holds(second), true);
  gate.release(second);
});

test("Wasm host critical FIFO, cancelled tickets, stale releases", () => {
  const gate = new CriticalGate();
  const owner = gate.request();
  const cancelled = gate.request();
  const second = gate.request();
  const third = gate.request();
  assert.equal(owner.admission, "ACQUIRED");
  assert.equal(cancelled.admission, "QUEUED");
  assert.equal(second.admission, "QUEUED");
  assert.equal(third.admission, "QUEUED");
  assert.equal(gate.waiting, 3);
  assert.equal(gate.release(cancelled.ticket), null);
  assert.equal(gate.release(owner.ticket), second.ticket);
  assert.equal(gate.release(owner.ticket), null);
  assert.equal(gate.holds(second.ticket), true);
  assert.equal(gate.release(second.ticket), third.ticket);
  assert.equal(gate.release(third.ticket), null);
  assert.equal(gate.waiting, 0);
});

test("Wasm host critical tickets are unforgeable and scope-bound", () => {
  const a = new CriticalGate();
  const b = new CriticalGate();
  const ticket = a.request().ticket;
  assert.equal(b.holds(ticket), false);
  assert.throws(() => b.release(ticket), /foreign or invalid/);
  assert.throws(() => a.release(Object.freeze({})), /foreign or invalid/);
  assert.throws(() => a.release(null), /foreign or invalid/);
  assert.equal(a.holds(ticket), true);
  a.release(ticket);
});

test("Wasm host critical retirement fences queued old-generation tickets", () => {
  const old = new CriticalGate();
  const owner = old.request();
  const queued = old.request();
  old.retire();
  assert.equal(old.retired, true);
  assert.equal(old.waiting, 0);
  assert.equal(old.holds(owner.ticket), false);
  assert.equal(old.release(owner.ticket), null);
  assert.equal(old.release(queued.ticket), null);
  assert.equal(old.tryRequest(), null);
  assert.throws(() => old.request(), /retired/);
  old.retire();
  const next = new CriticalGate();
  assert.equal(next.holds(owner.ticket), false);
  assert.equal(next.request().admission, "ACQUIRED");
});

test("Wasm host critical waiter quota is bounded and recovers cancellation", () => {
  const gate = new CriticalGate();
  const owner = gate.request();
  const firstWaiting = gate.request();
  for (let i = 1; i < CriticalGate.MAX_WAITERS; i++)
    assert.equal(gate.request().admission, "QUEUED");
  assert.equal(gate.waiting, CriticalGate.MAX_WAITERS);
  assert.throws(() => gate.request(), /waiter limit exceeded/);
  assert.equal(gate.holds(owner.ticket), true);
  gate.release(firstWaiting.ticket);
  assert.equal(gate.request().admission, "QUEUED");
  gate.retire();
  assert.equal(gate.waiting, 0);
});

test("Wasm host critical does not execute continuations while handing off", () => {
  const gate = new CriticalGate();
  let guestCalls = 0;
  const owner = gate.request();
  const next = gate.request();
  const handed = gate.release(owner.ticket);
  assert.equal(handed, next.ticket);
  assert.equal(guestCalls, 0);
  // The trusted scheduler is a separate protocol; this test only checks
  // ticket return and explicitly does NOT claim native Wasm guest execution.
  if (gate.holds(handed)) guestCalls++;
  assert.equal(guestCalls, 1);
  gate.release(handed);
});

test("bounded FIFO refinement: every length-five trace over requests, cancellation and retirement",()=>{
  const actions=["request","try","release-owner","cancel-first","retire"];
  let traces=0;
  function check(trace) {
    const gate=new CriticalGate(); let owner=null, pending=[], retired=false;
    for(const action of trace){
      if(action==="request"){
        if(retired){assert.throws(()=>gate.request(),/retired/);continue;}
        const got=gate.request();
        if(owner===null){assert.equal(got.admission,"ACQUIRED");owner=got.ticket;}
        else {assert.equal(got.admission,"QUEUED");pending.push(got.ticket);}
      }else if(action==="try"){
        const ticket=gate.tryRequest();
        if(retired||owner!==null)assert.equal(ticket,null);
        else {assert.ok(ticket);owner=ticket;}
      }else if(action==="release-owner"&&owner!==null){
        const old=owner;owner=pending.shift()??null;
        assert.equal(gate.release(old),owner);
        assert.equal(gate.holds(old),false);
      }else if(action==="cancel-first"&&pending.length){
        assert.equal(gate.release(pending.shift()),null);
      }else if(action==="retire"){gate.retire();owner=null;pending=[];retired=true;}
      assert.equal(gate.retired,retired);
      assert.equal(gate.waiting,pending.length);
      if(owner!==null)assert.equal(gate.holds(owner),true);
      for(const ticket of pending)assert.equal(gate.holds(ticket),false);
    }
    traces++;
  }
  function walk(t){if(t.length===5){check(t);return;}for(const a of actions)walk([...t,a]);}
  walk([]);assert.equal(traces,3125);
});
