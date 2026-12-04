import test from 'node:test';
import assert from 'node:assert/strict';
import {OresVM} from '../src/tenant-vm.mjs';

// Matches the native Wasmtime valid_tenant_id contract. Enumerate UTF-16
// units independently from the implementation regex; non-ASCII always fails.
function oracle(id) {
  if (typeof id !== 'string' || id.length < 1 || id.length > 128 || id === '.' || id === '..') return false;
  for (const c of id) {
    const n = c.codePointAt(0);
    if (!(n >= 48 && n <= 57 || n >= 65 && n <= 90 || n >= 97 && n <= 122 || n === 45 || n === 46 || n === 95)) return false;
  }
  return true;
}
test('tenant ID admission matches native ASCII grammar; denial is atomic', () => {
  const vm = new OresVM({maxTenants:1,maxWorkers:1});
  let accepted = 0, rejected = 0;
  const check = id => {
    if (oracle(id)) {
      const h = vm.createIsolate({tenantId:id});
      assert.equal(h.generation, ++accepted);
      assert.equal(vm.snapshot(h).tenantId, id);
      vm.beginShutdown(h); vm.completeShutdown(h); vm.destroy(h);
      assert.throws(() => vm.snapshot(h), /stale|foreign/);
    } else {
      assert.throws(() => vm.createIsolate({tenantId:id}), /invalid tenant id/);
      rejected++;
    }
  };
  for (let i=0;i<=0xffff;i++) {
    const c=String.fromCharCode(i); check(c); check('a'+c); check(c+'a');
  }
  for (let n=0;n<=130;n++) check('a'.repeat(n));
  for (const x of ['..','...','.a','a.','a..','../a','a/b','a\\b','a\n','a\r','a\u2028','a\u2029','😀',null,undefined,1,{},[]]) {
    // Explicit undefined is rejected by destructured createIsolate as well.
    check(x);
  }
  assert.ok(accepted > 0 && rejected > 0);
  console.log('TENANT_ID_NATIVE_PARITY', {accepted,rejected});
});
