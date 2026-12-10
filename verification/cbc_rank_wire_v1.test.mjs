import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]),{});
const e=instance.exports,mem=e.memory.buffer;
const identity=new Uint8Array(mem,e.identity_ptr(),128),wire=new Uint8Array(mem,e.wire_ptr(),16528),ranks=new Int32Array(mem,e.ranks_ptr(),4097);
const id=Uint8Array.from({length:128},(_,i)=>(i*37+11)&255);
function encode(r){identity.set(id);if(r.length>4097)return null;ranks.set(r);const n=e.encode_rank(r.length);return n<0?null:wire.slice(0,n);}
function decode(expected,n,w){identity.set(expected);wire.set(w);ranks.fill(1234567);const result=e.decode_rank(n,w.length);if(result<0){assert.ok(ranks.every(x=>x===1234567),'failure changed ranks');return null;}return ranks.slice(0,result);}
const emit=b=>process.stdout.write(b);
let cases=0,negative=0;
for(let n=0;n<=5;n++)for(let k=0;k<(n+1)**n;k++){
  let v=k;const r=Int32Array.from({length:n},()=>{const x=v%(n+1)-1;v=Math.floor(v/(n+1));return x;});
  const w=encode(r);assert.ok(w);assert.deepEqual(decode(id,n,w),r);emit(w);cases++;
}
const max=new Int32Array(4097).fill(4096),big=encode(max);assert.deepEqual(decode(id,max.length,big),max);emit(big);
const sample=encode(Int32Array.of(-1,1,0));
for(let i=0;i<140;i++)for(let bit=0;bit<8;bit++){const b=sample.slice();b[i]^=1<<bit;assert.equal(decode(id,3,b),null);negative++;}
for(let n=0;n<sample.length;n++){assert.equal(decode(id,3,sample.subarray(0,n)),null);negative++;}
const long=new Uint8Array(sample.length+1);long.set(sample);assert.equal(decode(id,3,long),null);negative++;
assert.equal(decode(id,4,sample),null);negative++;
const wrong=id.slice();wrong[127]^=1;assert.equal(decode(wrong,3,sample),null);negative++;
for(const v of [0x80000000,0xfffffffe,3,0x7fffffff]){const b=sample.slice();new DataView(b.buffer).setUint32(148,v,false);assert.equal(decode(id,3,b),null);negative++;}
for(const r of [Int32Array.of(-2),Int32Array.of(1),new Int32Array(4098)]){const before=wire.slice();assert.equal(encode(r),null);assert.deepEqual(wire,before);negative++;}
assert.equal(e.encode_rank(4098),-1);assert.equal(e.encode_rank(-1),-1);
assert.equal(e.decode_rank(4098,140),-1);assert.equal(e.decode_rank(0,-1),-1);
assert.deepEqual([cases,negative,big.length],[8477,1282,16528]);
console.error(`CBC_WASM_WIRE_PASS cases=${cases} max=1 negative=${negative} controls=4 bytes=${big.length}`);
