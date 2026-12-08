import test from "node:test";
import assert from "node:assert/strict";
import {OresVM} from "../src/tenant-vm.mjs";

// Real no-import Wasm module: bounded memory 1..1 pages and main() -> i64 42.
const PURE_CORE = Uint8Array.from([
  0,97,115,109,1,0,0,0, 1,5,1,96,0,1,126, 3,2,1,0,
  5,4,1,1,1,1, 7,17,2,
  4,109,97,105,110,0,0, 6,109,101,109,111,114,121,2,0,
  10,6,1,4,0,66,42,11
]);

test("two tenant VM handles execute separate admitted worker guests", async () => {
  const vm = new OresVM({maxTenants: 2, maxWorkers: 2});
  const a = vm.createIsolate({tenantId: "tenant-a"});
  const b = vm.createIsolate({tenantId: "tenant-b"});
  assert.throws(() => vm.createIsolate({tenantId:"tenant-c"}), /quota/);
  assert.throws(() => vm.createIsolate({tenantId:"tenant-a"}), /duplicate/);
  vm.start(a); vm.start(b);
  const results = await Promise.all([vm.runGuest(a, PURE_CORE), vm.runGuest(b, PURE_CORE)]);
  assert.equal(results[0].value, 42n);
  assert.equal(results[1].value, 42n);
  assert.equal(vm.snapshot(a).activeWorkers, 0);
  vm.beginShutdown(a);
  await assert.rejects(vm.runGuest(a, PURE_CORE), /admission/);
  assert.equal((await vm.runGuest(b, PURE_CORE)).value, 42n);
  vm.completeShutdown(a); vm.destroy(a);
  assert.throws(() => vm.snapshot(a), /stale/);
  const a2 = vm.createIsolate({tenantId:"tenant-a"});
  assert.notEqual(a2.generation, a.generation);
  vm.start(a2);
  assert.equal((await vm.runGuest(a2, PURE_CORE)).value,42n);
  vm.beginShutdown(a2); vm.completeShutdown(a2); vm.destroy(a2);
  vm.beginShutdown(b); vm.completeShutdown(b); vm.destroy(b);
});

test("worker quotas and shutdown pin until real worker termination", async () => {
  const vm = new OresVM({maxWorkers:1});
  const a = vm.createIsolate({tenantId:"busy"}); vm.start(a);
  const running = vm.runGuest(a, PURE_CORE);
  assert.equal(vm.snapshot(a).activeWorkers,1);
  await assert.rejects(vm.runGuest(a, PURE_CORE), /quota/);
  vm.beginShutdown(a);
  assert.throws(() => vm.completeShutdown(a), /active/);
  assert.equal((await running).value,42n);
  vm.completeShutdown(a); vm.destroy(a);
});

test("isolate capabilities are identity-based, not reconstructible", () => {
  const vm = new OresVM();
  const a = vm.createIsolate({tenantId:"s"});
  assert.throws(() => vm.start({...a}), /stale/);
  assert.throws(() => new OresVM().start(a), /stale/);
  vm.beginShutdown(a); vm.completeShutdown(a); vm.destroy(a);
  assert.throws(() => vm.start(a), /stale/);
});

test("trapped worker retires its own tenant before replacement and preserves peer", async () => {
  // Valid Wasm with an unreachable instruction, not a malformed input.
  const trap=PURE_CORE.slice();
  trap[trap.length-3]=0; trap[trap.length-2]=1;
  assert.equal(WebAssembly.validate(trap),true);
  const vm=new OresVM({maxTenants:2,maxWorkers:2});
  const foreignVm=new OresVM({maxTenants:1,maxWorkers:1});
  const foreign=foreignVm.createIsolate({tenantId:"same"});
  foreignVm.start(foreign);
  const peer=vm.createIsolate({tenantId:"peer"});
  vm.start(peer);
  let prior;
  for(let i=0;i<8;i++){
    const old=vm.createIsolate({tenantId:"same"});
    vm.start(old);
    assert.throws(()=>vm.snapshot(foreign),/stale or foreign/);
    await assert.rejects(vm.runGuest(foreign,PURE_CORE),/stale or foreign/);
    if(prior){
      assert.throws(()=>vm.snapshot(prior),/stale or foreign/);
      assert.throws(()=>vm.beginShutdown(prior),/stale or foreign/);
      await assert.rejects(vm.runGuest(prior,PURE_CORE),/stale or foreign/);
    }
    const failed=vm.runGuest(old,trap);
    const rejection=assert.rejects(failed,/guest rejected or failed.*unreachable/i);
    const healthy=vm.runGuest(peer,PURE_CORE);
    assert.equal(vm.snapshot(old).activeWorkers,1);
    assert.equal(vm.snapshot(peer).activeWorkers,1);
    vm.beginShutdown(old);
    assert.throws(()=>vm.completeShutdown(old),/active/);
    assert.throws(()=>vm.destroy(old),/stop/);
    assert.throws(()=>vm.createIsolate({tenantId:"same"}),/duplicate/);
    await rejection;
    assert.equal(vm.snapshot(old).activeWorkers,0);
    vm.completeShutdown(old);vm.destroy(old);
    assert.equal((await healthy).value,42n);
    assert.equal(vm.snapshot(peer).phase,"running");
    assert.equal(vm.snapshot(peer).activeWorkers,0);
    prior=old;
  }
  const replacement=vm.createIsolate({tenantId:"same"});
  vm.start(replacement);
  assert.throws(()=>vm.beginShutdown(prior),/stale or foreign/);
  assert.equal((await vm.runGuest(replacement,PURE_CORE)).value,42n);
  assert.equal((await foreignVm.runGuest(foreign,PURE_CORE)).value,42n);
  for(const h of [replacement,peer]){
    vm.beginShutdown(h);vm.completeShutdown(h);vm.destroy(h);
  }
  foreignVm.beginShutdown(foreign);foreignVm.completeShutdown(foreign);foreignVm.destroy(foreign);
  console.log("TENANT_TRAP_INCARNATION_PASS cycles=8");
});

test("isolate authority rejection never reads caller-owned properties", async () => {
  const vm = new OresVM({maxTenants: 2, maxWorkers: 1});
  const live = vm.createIsolate({tenantId:"same"});
  const other = new OresVM({maxTenants: 1, maxWorkers: 1});
  const foreign = other.createIsolate({tenantId:"same"});
  let reads = 0;
  const poison = () => { reads++; throw Error("unexpected authority property read"); };
  const accessor = {get tenantId(){return poison();}, get generation(){return poison();}};
  const proxy = new Proxy(live, {get(){return poison();}, getPrototypeOf(){return poison();}});
  const revocable = Proxy.revocable(live, {}); revocable.revoke();
  vm.start(live);
  const before = vm.snapshot(live);
  for (const forged of [accessor, proxy, revocable.proxy, {...live}, foreign, Object.create(live)]) {
    for (const op of ["start","beginShutdown","completeShutdown","destroy","snapshot"]) {
      assert.throws(() => vm[op](forged), /stale or foreign isolate handle/);
    }
    await assert.rejects(vm.runGuest(forged, PURE_CORE), /stale or foreign isolate handle/);
    assert.deepEqual(vm.snapshot(live), before);
  }
  assert.equal(reads, 0);
  assert.equal((await vm.runGuest(live, PURE_CORE)).value, 42n);
  vm.beginShutdown(live); vm.completeShutdown(live); vm.destroy(live);
  const fresh = vm.createIsolate({tenantId:"same"});
  assert.notEqual(fresh.generation,live.generation);
  assert.throws(() => vm.snapshot(live), /stale or foreign/);
  vm.start(fresh);
  assert.equal((await vm.runGuest(fresh,PURE_CORE)).value,42n);
  vm.beginShutdown(fresh); vm.completeShutdown(fresh); vm.destroy(fresh);
  other.beginShutdown(foreign); other.completeShutdown(foreign); other.destroy(foreign);
});
