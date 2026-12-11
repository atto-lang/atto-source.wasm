import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]),{});
const {memory,shard_buffer,shard_index_v1}=instance.exports;
const bytes=new Uint8Array(memory.buffer,shard_buffer(),32);
const {counts,vectors}=JSON.parse(readFileSync(new URL('./routing_goldens.json',import.meta.url)));
function check(d,n,expected){bytes.set(d);assert.equal(shard_index_v1(32,n),expected);assert.deepEqual(Buffer.from(bytes),d);}
let goldens=0;
for(const [hex,expected] of vectors) for(let i=0;i<counts.length;i++){check(Buffer.from(hex,'hex'),counts[i],expected[i]);goldens++;}
let state=0x76cfaeb1;
const next=()=>state=(Math.imul(state,1664525)+1013904223)>>>0;
for(let i=0;i<100000;i++){
 const d=Buffer.from(Array.from({length:32},()=>next()>>>24));const n=1+next()%2147483647;
 check(d,n,Number(BigInt('0x'+d.toString('hex'))%BigInt(n)));
}
const before=Buffer.from(bytes);let rejected=0;
for(const n of [0,2147483648,4294967295]){assert.equal(shard_index_v1(32,n),-1);rejected++;}
for(const len of [0,1,31,33,4294967295]){assert.equal(shard_index_v1(len,7),-1);rejected++;}
assert.deepEqual(Buffer.from(bytes),before);
console.log(JSON.stringify({goldens,oracle:100000,rejected,imports:0}));
