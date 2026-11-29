import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {OresVM} from '../src/tenant-vm.mjs';
import {GuestWorkerRetirementUnconfirmed} from '../src/isolated-runner.mjs';

// A finite, actual Wasm guest with a constant result. Inject only the
// termination receipt failure after native Worker.terminate completes.
const bytes = Buffer.from('0061736d010000000105016000017e03020100050401010102071102046d61696e0000066d656d6f727902000a06010400422a0b','hex');
test('tenant and host credit remain charged when worker retirement is unconfirmed', async () => {
  const vm = new OresVM({maxTenants:2,maxWorkers:1});
  const a=vm.createIsolate({tenantId:'a'}),b=vm.createIsolate({tenantId:'b'});
  vm.start(a);vm.start(b);
  const terminate=Worker.prototype.terminate;
  Worker.prototype.terminate=async function(...args){
    await terminate.apply(this,args);
    throw new Error('injected receipt failure after native termination');
  };
  try {
    await assert.rejects(vm.runGuest(a,bytes),GuestWorkerRetirementUnconfirmed);
  } finally {Worker.prototype.terminate=terminate;}
  assert.equal(vm.snapshot(a).activeWorkers,1);
  assert.equal(vm.snapshot(a).phase,'quiescing');
  await assert.rejects(vm.runGuest(a,bytes),/admission closed/);
  await assert.rejects(vm.runGuest(b,bytes),/quota exceeded/);
  assert.throws(()=>vm.completeShutdown(a),/executions still active/);
  assert.throws(()=>vm.destroy(a),/must stop/);
  assert.throws(()=>vm.createIsolate({tenantId:'a'}),/duplicate tenant/);
  vm.beginShutdown(b);vm.completeShutdown(b);vm.destroy(b);
});
