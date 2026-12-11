import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {admitPinnedBrowserGuest} from '../src/pinned-browser-guest.mjs';
// Minimal i64 browser guest; this test is host admission, not compiler evidence.
const guest=Uint8Array.from([0,97,115,109,1,0,0,0,1,5,1,96,0,1,126,3,2,1,0,7,8,1,4,109,97,105,110,0,0,10,6,1,4,0,66,42,11]);
const hash=b=>createHash('sha256').update(b).digest('hex');
test('pin checked against private snapshot before async admission',async()=>{
  const src=guest.slice();const pin=hash(src);
  const pending=admitPinnedBrowserGuest(src,pin);src.fill(0);
  const admitted=await pending;
  assert.equal(new WebAssembly.Instance(admitted.module).exports.main(),42n);
  assert.equal(hash(admitted.bytes),pin);
  admitted.bytes.fill(0);assert.equal(new WebAssembly.Instance(admitted.module).exports.main(),42n);
});
test('all single-bit mutations denied against original pin',async()=>{
  const pin=hash(guest);
  for(let i=0;i<guest.length;i++)for(let bit=0;bit<8;bit++){
    const b=guest.slice();b[i]^=1<<bit;
    await assert.rejects(admitPinnedBrowserGuest(b,pin),/E_PIN/);
  }
});
test('malformed pin, shared backing and invalid module denied',async()=>{
  for(const pin of [null,42,'','A'.repeat(64),'g'.repeat(64),'a'.repeat(63)])
    await assert.rejects(admitPinnedBrowserGuest(guest,pin),/E_PIN_FORMAT/);
  const shared=new Uint8Array(new SharedArrayBuffer(guest.length));shared.set(guest);
  await assert.rejects(admitPinnedBrowserGuest(shared,hash(guest)),/SharedArrayBuffer/);
  const invalid=guest.slice();invalid[0]=255;
  await assert.rejects(admitPinnedBrowserGuest(invalid,hash(invalid)),/E_WASM_INVALID/);
});
