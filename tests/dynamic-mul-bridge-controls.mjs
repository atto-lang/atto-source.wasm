import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cases,verifyGuest,verifyReceipt} from './dynamic-mul-bridge.mjs';
// Handwritten modules are oracle controls, not compiler output.
const section=(id,x)=>[id,x.length,...x];
const name=s=>[s.length,...Buffer.from(s)];
const guest=body=>Uint8Array.from([0,97,115,109,1,0,0,0,
  ...section(1,[1,0x60,0,1,0x7e]),...section(3,[1,0]),
  ...section(7,[1,...name('main'),0,0]),...section(10,[1,body.length+2,0,...body,0x0b])]);
const value=guest([0x42,42]),trap=guest([0]);
verifyGuest(value,'42');verifyGuest(trap,null);
assert.throws(()=>verifyGuest(value,'43'));
assert.throws(()=>verifyGuest(value,null));
assert.throws(()=>verifyGuest(trap,'42'));
assert.throws(()=>verifyGuest(Uint8Array.of(0),null));
const sha=b=>createHash('sha256').update(b).digest('hex');
const compiler='a'.repeat(64),row=cases[0];
const receipt={sourceSha256:row.source_sha256,compilerSha256:compiler,wasmSha256:sha(value),
  importCount:0,exportName:'main',wasmBytes:value.length,llvmIrSha256:'b'.repeat(64)};
verifyReceipt(receipt,value,row,compiler);
for(const [key,bad] of Object.entries({sourceSha256:'bad',compilerSha256:'bad',wasmSha256:'bad',importCount:1,exportName:'other',wasmBytes:0,llvmIrSha256:'bad'}))
  assert.throws(()=>verifyReceipt({...receipt,[key]:bad},value,row,compiler));
console.log('HOST_CONTROL_ONLY: 3 positive, 11 negative controls passed');
