import test from "node:test";
import assert from "node:assert/strict";
import {OresVM} from "../src/tenant-vm.mjs";

// Original clang17 fixture has an unused table. Preserve it as a negative
// admission control, rather than relaxing the strict no-table guest policy.
const COUNTER_WITH_TABLE = Buffer.from(
 "AGFzbQEAAAABBQFgAAF+AwIBAAQFAXABAQEFBAEBAgIGCAF/AUGQiAQLBxECBm1lbW9yeQIABG1haW4AAAofAR0BAX5BAEEAKQOAiICAAEIBfCIANwOAiICAACAACwA9BG5hbWUAGRh0ZW5hbnRfY291bnRlcl93YXNtLndhc20BBwEABG1haW4HEgEAD19fc3RhY2tfcG9pbnRlcgB/CXByb2R1Y2VycwEMcHJvY2Vzc2VkLWJ5AQVjbGFuZ18xNy4wLjAgKGh0dHBzOi8vZ2l0aHViLmNvbS9zd2lmdGxhbmcvbGx2bS1wcm9qZWN0LmdpdCAxMDk5OWI2ZDAzNGZlMzE4ZjNkNTZjODNiZGRiNjU3MjU5M2E4YmIwKQBJD3RhcmdldF9mZWF0dXJlcwQrCm11bHRpdmFsdWUrD211dGFibGUtZ2xvYmFscysPcmVmZXJlbmNlLXR5cGVzKwhzaWduLWV4dA==",
 "base64"
);

// Same fixed memory and counter instructions, with unused table and custom
// sections removed. Synthetic fixture, not Atto source compilation.
const COUNTER = Buffer.from(
 "AGFzbQEAAAABBQFgAAF+AwIBAAUEAQECAgYIAX8BQZCIBAsHEQIGbWVtb3J5AgAEbWFpbgAACh8BHQEBfkEAQQApA4CIgIAAQgF8IgA3A4CIgIAAIAAL",
 "base64"
);
test("table-bearing fixture remains denied and releases the tenant worker slot", async () => {
  const vm = new OresVM({maxWorkers:1});
  const a=vm.createIsolate({tenantId:"table-negative"});
  vm.start(a);
  await assert.rejects(vm.runGuest(a,COUNTER_WITH_TABLE),/table section is not yet admitted/);
  assert.equal(vm.snapshot(a).activeWorkers,0);
  assert.equal((await vm.runGuest(a,COUNTER)).value,1n);
  vm.beginShutdown(a);vm.completeShutdown(a);vm.destroy(a);
});
test("table-free counter has independent actual Wasm instance memory", () => {
  const module=new WebAssembly.Module(COUNTER);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const a=new WebAssembly.Instance(module),b=new WebAssembly.Instance(module);
  assert.equal(a.exports.main(),1n);
  assert.equal(a.exports.main(),2n);
  assert.equal(b.exports.main(),1n);
  assert.notEqual(a.exports.memory.buffer,b.exports.memory.buffer);
});
test("real disposable Wasm workers get separate fresh linear memory", async () => {
  const vm = new OresVM({maxTenants:2,maxWorkers:2});
  const a = vm.createIsolate({tenantId:"a",maxWorkers:1});
  const b = vm.createIsolate({tenantId:"b",maxWorkers:1});
  vm.start(a);vm.start(b);
  // The same Wasm instance would return 1 then 2. Distinct workers should
  // each return 1. Tenant globals are NOT persistent across calls yet.
  const [one,other]=await Promise.all([vm.runGuest(a,COUNTER),vm.runGuest(b,COUNTER)]);
  assert.equal(one.value,1n);assert.equal(other.value,1n);
  assert.equal((await vm.runGuest(a,COUNTER)).value,1n);
  assert.equal(vm.snapshot(a).activeWorkers,0);
  assert.equal(vm.snapshot(b).activeWorkers,0);
  vm.beginShutdown(a);vm.completeShutdown(a);vm.destroy(a);
  vm.beginShutdown(b);vm.completeShutdown(b);vm.destroy(b);
});
test("guest failures release worker slots without corrupting other tenants", async () => {
  const vm = new OresVM({maxWorkers:1});
  const a = vm.createIsolate({tenantId:"a"});
  const b = vm.createIsolate({tenantId:"b"});
  vm.start(a);vm.start(b);
  await assert.rejects(vm.runGuest(a,COUNTER,{expectedSha256:"0".repeat(64)}),
    /guest rejected|SHA-256|mismatch/);
  assert.equal(vm.snapshot(a).activeWorkers,0);
  assert.equal((await vm.runGuest(b,COUNTER)).value,1n);
  assert.equal((await vm.runGuest(a,COUNTER)).value,1n);
  vm.beginShutdown(a);vm.completeShutdown(a);vm.destroy(a);
  vm.beginShutdown(b);vm.completeShutdown(b);vm.destroy(b);
});
