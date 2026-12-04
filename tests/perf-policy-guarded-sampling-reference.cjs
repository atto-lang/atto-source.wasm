'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
// Standalone synthetic Wasm guest; deliberately not Atto compiler output.
// Both guard and remainder execute inside Wasm. The guest returns i32 0/1.
const body = [0,0x20,0,0x42,0,0x53, // k <s 0
  0x20,1,0x42,1,0x53,0x72,          // OR n <s 1
  0x20,1,0x42,0x80,0x80,0x04,0x55,0x72, // OR n >s 65536
  0x04,0x7f,0x41,0,0x05,             // if invalid return 0 else
  0x20,0,0x20,1,0x81,0x50,0x0b,0x0b]; // i64.rem_s; i64.eqz; end
const wasm=Uint8Array.from([0,97,115,109,1,0,0,0,1,7,1,0x60,2,0x7e,0x7e,1,0x7f,3,2,1,0,7,10,1,6,115,97,109,112,108,101,0,0,10,body.length+2,1,body.length,...body]);
assert(WebAssembly.validate(wasm));
const module_ = new WebAssembly.Module(wasm); assert.deepEqual(WebAssembly.Module.imports(module_),[]);
const {sample}=new WebAssembly.Instance(module_).exports;
const MAX=(1n<<63n)-1n, MIN=-(1n<<63n), MASK=(1n<<64n)-1n;
let admitted=0,rejected=0,yes=0,no=0;
function check(k,n){const valid=k>=0n&&n>=1n&&n<=65536n;const want=valid&&k-(k/n)*n===0n;const got=sample(k,n);assert.equal(got,Number(want),`${k},${n}`);if(valid)admitted++;else rejected++;if(got)yes++;else no++;}
const ds=[1n,2n,3n,7n,15n,16n,31n,255n,256n,1023n,32767n,32768n,65535n,65536n];
for(let k=0n;k<65536n;k++)for(const n of ds)check(k,n);
const edges=[MIN,MIN+1n,-65536n,-1n,0n,1n,2n,65535n,65536n,65537n,MAX-1n,MAX];
for(const k of edges)for(const n of edges)check(k,n);
let s=0x4a821324e173d291n;function next(){s=(s*6364136223846793005n+1442695040888963407n)&MASK;return s;}
for(let i=0;i<100000;i++){const k=next()&MAX,n=(next()&65535n)+1n;check(k,n);check(-k-1n,n);check(k,-n);}
// Negative controls: remove the zero-divisor guard, or mutate the threshold.
const unguarded=Uint8Array.from([0,97,115,109,1,0,0,0,1,7,1,0x60,2,0x7e,0x7e,1,0x7e,3,2,1,0,7,7,1,3,114,101,109,0,0,10,9,1,7,0,0x20,0,0x20,1,0x81,0x0b]);
assert.throws(()=>new WebAssembly.Instance(new WebAssembly.Module(unguarded)).exports.rem(0n,0n),WebAssembly.RuntimeError);
const mutated=wasm.slice();const threshold=mutated.findIndex((x,i)=>x===0x80&&mutated[i+1]===0x80&&mutated[i+2]===0x04);assert(threshold>=0);mutated[threshold]=0x81;const wrong=new WebAssembly.Instance(new WebAssembly.Module(mutated)).exports.sample;assert.notEqual(wrong(0n,65537n),sample(0n,65537n));
console.log(JSON.stringify({node:process.version,admitted,rejected,yes,no,total:admitted+rejected,negativeControls:2,failures:0,wasmSha256:crypto.createHash('sha256').update(wasm).digest('hex')}));
