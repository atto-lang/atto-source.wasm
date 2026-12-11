import test from 'node:test';
import assert from 'node:assert/strict';
import {encode,decode} from '../src/actor-adt-data-wire-v1.mjs';
const hex=s=>Uint8Array.from(Buffer.from(s,'hex'));
const err=p=>Uint8Array.of(65,84,65,68,1,1,2,p.length&255,p.length>>8,...p);
test('canonical vectors, owned result and bounded Unicode',()=>{
  for(const [v,h] of [[{kind:'none'},'41544144010100'],[{kind:'ok',value:42n},'415441440101012a00000000000000'],[{kind:'ok',value:-1n},'41544144010101ffffffffffffffff'],[{kind:'ok',value:-(1n<<63n)},'415441440101010000000000000080'],[{kind:'err',value:''},'415441440101020000'],[{kind:'err',value:'é'},'415441440101020200c3a9'],[{kind:'err',value:'\uFEFF'},'415441440101020300efbbbf']]){
    assert.deepEqual(encode(v),hex(h));const w=hex(h);const decoded=decode(w);w.fill(0);assert.deepEqual(decoded,v);
  }
  for(const s of ['😀','é'.repeat(128),'\uFEFFx'])assert.deepEqual(decode(encode({kind:'err',value:s})),{kind:'err',value:s});
  for(const s of ['\ud800','\udc00','é'.repeat(129)])assert.throws(()=>encode({kind:'err',value:s}),RangeError);
  for(const n of [1,1n<<63n,-(1n<<63n)-1n])assert.throws(()=>encode({kind:'ok',value:n}),RangeError);
});
test('exhaustive two-byte UTF8 domain and exact reencoding',()=>{
  let accepted=0;
  for(let a=0;a<256;a++)for(let b=0;b<256;b++){
    const valid=(a<128&&b<128)||(a>=194&&a<=223&&b>=128&&b<=191);
    const w=err([a,b]);
    if(valid){assert.deepEqual(encode(decode(w)),w);accepted++;}
    else assert.throws(()=>decode(w),RangeError);
  }
  assert.equal(accepted,18304);
});
test('exhaustive lengths and tag bounds',()=>{
  for(let tag=3;tag<256;tag++)assert.throws(()=>decode(Uint8Array.of(65,84,65,68,1,1,tag)),RangeError);
  for(let n=0;n<65536;n++){const w=err([120]);new DataView(w.buffer).setUint16(7,n,true);if(n===1)assert.equal(decode(w).value,'x');else assert.throws(()=>decode(w),RangeError);}
  for(let i=0;i<6;i++){const w=err([120]);w[i]^=1;assert.throws(()=>decode(w),RangeError);}
  for(const p of [[0xed,0xa0,0x80],[0xf4,0x90,0x80,0x80],[0xc0,0xaf],[0xe2,0x82],Array(257).fill(120)])assert.throws(()=>decode(err(p)),RangeError);
});

test('byte snapshots use actual view extent and never caller iterators',()=>{
 const input=encode({kind:'ok',value:42n});
 Object.defineProperty(input,Symbol.iterator,{value(){throw new Error('unexpected iterator');}});
 Object.defineProperty(input,'length',{value:0});
 Object.defineProperty(input,'buffer',{value:new ArrayBuffer(0)});
 assert.deepEqual(decode(input),{kind:'ok',value:42n});
 const larger=new Uint8Array(20);larger.set(encode({kind:'none'}),3);
 assert.deepEqual(decode(larger.subarray(3,10)),{kind:'none'});
 assert.throws(()=>decode(new Uint16Array(7)),RangeError);
 assert.throws(()=>decode(new Uint8Array(new SharedArrayBuffer(7))),RangeError);
 assert.throws(()=>decode(new Proxy(encode({kind:'none'}),{})),RangeError);
 let calls=0;const v={kind:'ok',get value(){calls++;return 42n;}};
 assert.deepEqual(decode(encode(v)),{kind:'ok',value:42n});assert.equal(calls,1);
});
