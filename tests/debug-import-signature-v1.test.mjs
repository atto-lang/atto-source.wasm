import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {instantiate_debug_scalar_v1 as instantiate} from '../src/debug-scalar-port-v1.node.mjs';
import {require_debug_import_signature_v1 as requireAbi} from '../src/debug-import-signature-v1.mjs';
const header = [0,97,115,109,1,0,0,0];
const leb = n => { const out=[]; do {const b=n%128; n=Math.floor(n/128);out.push(b+(n?128:0));}while(n);return out; };
const section = (id,body) => [id,...leb(body.length),...body];
const name = s => [s.length,...Buffer.from(s)];
const type = (params,returns=[]) => [0x60,...leb(params.length),...params,...leb(returns.length),...returns];
const I32=0x7f,I64=0x7e,F32=0x7d;
const good=type([I32,I32,I64]);
function moduleBytes(types=[good],index=0,opts={}) {
  const imp=[1,...name('env'),...name('debug_emit'),0,...leb(index)];
  const parts=[header,section(1,[...leb(types.length),...types.flat()]),section(2,imp)];
  if(opts.start || opts.run) {
    // A valid start function that calls the diagnostic import immediately.
    parts.push(section(3,[1,1]));
    if(opts.run) parts.push(section(7,[1,...name('run'),0,1]));
    if(opts.start) parts.push(section(8,[1]));
    const body=[0,0x41,0,0x41,1,0x42,42,0x10,0,0x0b];
    parts.push(section(10,[1,...leb(body.length),...body]));
  }
  return Uint8Array.from(parts.flat());
}
const valid = b => { assert.equal(WebAssembly.validate(b),true); requireAbi(b); };
const denied = b => { assert.equal(WebAssembly.validate(b),true); assert.throws(()=>requireAbi(b),/DBG_IMPORT_SIGNATURE/); };
test('real Wasm import signature checked, including nonzero type index',()=>{
  valid(moduleBytes()); valid(moduleBytes([type([], [I64]),good],1));
  for(const t of [type([I32,I32,I32]),type([I64,I32,I64]),type([I32,I32,I64],[I64]),type([]),type([I32,I32,I64,I32]),type([I32,F32,I64])]) denied(moduleBytes([t]));
  denied(moduleBytes([good,type([])],1));
});
test('reject a valid start section before any guest execution',()=>{
  const bytes=moduleBytes([good,type([])],0,{start:true});
  assert.equal(WebAssembly.validate(bytes),true);
  let emitted=0;
  new WebAssembly.Instance(new WebAssembly.Module(bytes),{env:{debug_emit(){++emitted;}}});
  assert.equal(emitted,1);
  denied(bytes);
});
test('bounded type inventory, section lengths and malformed encodings',()=>{
  valid(moduleBytes(Array(4096).fill(good),4095));
  denied(moduleBytes(Array(4097).fill(good),4096));
  denied(moduleBytes([type(Array(257).fill(I32)),good],1));
  const b=moduleBytes();
  for(let n=8;n<b.length;n++) assert.throws(()=>requireAbi(b.subarray(0,n)),/DBG_IMPORT_SIGNATURE/);
  assert.throws(()=>requireAbi(Uint8Array.from([...header,1,0xff,0xff,0xff,0xff,0x10])),/DBG_IMPORT_SIGNATURE/);
});

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const port = bytes => {
  const digest=hash(bytes), sites=[{path:'main.atto',line:1,column:1,kind:1,expression:'42'}];
  const grant=hash(JSON.stringify(['atto-debug-scalar-port-v1',digest,1,true,[['main.atto',1,1,1,'42']]]));
  return instantiate(bytes,digest,grant,sites,1,true);
};
test('integrated artifact-bound port rejects even correctly hashed incompatible modules',()=>{
  for(const t of [type([I32,I32,I32]),type([I32,I32,I64],[I64]),type([])]) {
    const bytes=moduleBytes([t]); assert.ok(WebAssembly.validate(bytes));
    assert.throws(()=>port(bytes),/DBG_IMPORT_SIGNATURE/);
  }
  const startup=moduleBytes([good,type([])],0,{start:true});
  assert.throws(()=>port(startup),/DBG_IMPORT_SIGNATURE/);
  const live=port(moduleBytes([good,type([])],0,{run:true}));
  assert.equal(live.poll(),null); live.exports.run();
  assert.equal(live.poll().bits,42n); assert.equal(live.poll(),null);
  live.close(); live.exports.run(); assert.equal(live.poll(),null);
});
