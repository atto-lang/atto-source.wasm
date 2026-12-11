import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { once } from 'node:events';
import { createMultiPoolReservationLedger as create } from '../src/multi-pool-reservation-ledger-v1.mjs';

// A structured-cloned receipt is data, not authority. Each worker owns its ledger;
// this does not implement or certify shared-memory synchronization.
if (!isMainThread) {
  const ledger = create([8n,16n],1);
  let current = null;
  parentPort.on('message', ({op, receipt}) => {
    if (op === 'reserve') {
      assert.equal(current,null);
      current=ledger.reserve([8n,16n]);assert(current);
      assert.equal(ledger.acknowledgeReclaim(receipt),false);
      assert.deepEqual(ledger.snapshot(),[8n,16n]);
      parentPort.postMessage(current);
    } else if (op === 'return') {
      assert(current);
      assert.equal(ledger.acknowledgeReclaim(receipt),false);
      assert.deepEqual(ledger.snapshot(),[8n,16n]);
      assert(ledger.acknowledgeReclaim(current));
      assert.equal(ledger.acknowledgeReclaim(current),false);
      current=null;
      assert.deepEqual(ledger.snapshot(),[0n,0n]);
      parentPort.postMessage('reclaimed');
    } else throw Error('unexpected operation');
  });
} else {
  const ledger=create([32n,64n],4);
  const workers=Array.from({length:4},()=>new Worker(new URL(import.meta.url)));
  async function call(worker, message) {
    const response=once(worker,'message');
    worker.postMessage(message);
    const [value]=await response;return value;
  }
  try {
    for(let round=0;round<16;round++){
      const receipts=workers.map(()=>ledger.reserve([8n,16n]));
      assert(receipts.every(Boolean));assert.deepEqual(ledger.snapshot(),[32n,64n]);
      const clones=await Promise.all(workers.map((worker,i)=>call(worker,{op:'reserve',receipt:receipts[i]})));
      for(const clone of clones)assert.equal(ledger.acknowledgeReclaim(clone),false);
      assert.deepEqual(ledger.snapshot(),[32n,64n]);
      const replies=await Promise.all(workers.map((worker,i)=>call(worker,{op:'return',receipt:clones[i]})));
      assert(replies.every(r=>r==='reclaimed'));
      for(const receipt of receipts){assert(ledger.acknowledgeReclaim(receipt));assert.equal(ledger.acknowledgeReclaim(receipt),false);}
      assert.deepEqual(ledger.snapshot(),[0n,0n]);
    }
    console.log('WORKER_RECEIPT_ISOLATION_PASS workers=4 rounds=16 cycles=64 cloned_denied=192 duplicates_denied=128 authenticated_reclaims=128');
  } finally {await Promise.all(workers.map(w=>w.terminate()));}
}
