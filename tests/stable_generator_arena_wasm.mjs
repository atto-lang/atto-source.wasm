import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const mod=new WebAssembly.Module(readFileSync(process.argv[2]));
assert.deepEqual(WebAssembly.Module.imports(mod),[]);
const e=new WebAssembly.Instance(mod,{}).exports;
const mem=e.memory.buffer.byteLength;
let arena=0n,receipts=[],profiles=0,operations=0;
assert.equal(e.allocate(0),0n);assert.equal(e.trim_one(),0);assert.equal(e.close_receipt(1n,1n),0);assert.equal(e.read_slot(1n,1n,0),0);assert.equal(e.read_value(),0n);
assert.equal(e.reset(7,1),0n);assert.equal(e.reset(72,65),0n);
const usage=()=>[0,1,2,3].map(i=>e.usage(i));
const bit=x=>x?'1':'0';
for(const line of readFileSync(process.argv[3],'utf8').split('\n')){
 if(!line||line.startsWith('#'))continue;
 const w=line.split(' '),op=w[0];
 if(op==='arena'){
  assert.deepEqual(usage(),[0,0,0,0]);const previous=arena;arena=e.reset(Number(w[1]),Number(w[2]));assert(arena>previous);receipts=[];profiles++;continue;
 }
 const id=Number(w[1]),slot=Number(w[2]),r=receipts[id]??0n;let actual;
 switch(op){
  case 'alloc':assert.equal(id,receipts.length);receipts.push(e.allocate(slot));actual=bit(receipts[id]);break;
  case 'close':actual=bit(e.close_receipt(arena,r));break;
  case 'write':actual=bit(e.write_slot(arena,r,slot,BigInt(w[3])));break;
  case 'read':actual=e.read_slot(arena,r,slot)?BigInt.asUintN(64,e.read_value()).toString():'-';break;
  case 'trim':actual=String(e.trim_one());break;
  case 'foreign':actual=bit(e.close_receipt(arena+1n,0x100000001n));break;
  default:throw Error(op);
 }
 assert.equal(actual,w.at(-5),line);assert.deepEqual(usage(),w.slice(-4).map(Number),line);assert.equal(e.audit(),1);assert.equal(e.memory.buffer.byteLength,mem);operations++;
}
assert.deepEqual(usage(),[0,0,0,0]);assert.equal(profiles,5);assert.equal(operations,10421);
const oldArena=e.reset(72,1),old=e.allocate(1);assert(old);assert.equal(e.write_slot(oldArena,old,0,99n),1);assert.equal(e.reset(72,1),0n);assert.equal(e.close_receipt(oldArena,old),1);assert.equal(e.trim_one(),64);
const nowArena=e.reset(72,1),now=e.allocate(1);assert.equal(now,old);assert.notEqual(nowArena,oldArena);assert.equal(e.close_receipt(oldArena,old),0);assert.equal(e.read_slot(nowArena,now,0),1);assert.equal(e.read_value(),0n);assert.equal(e.write_slot(nowArena,now,0,77n),1);assert.equal(e.read_slot(nowArena,now,0),1);assert.equal(e.read_value(),77n);assert.equal(e.read_slot(oldArena,old,0),0);assert.equal(e.read_value(),0n);assert.equal(e.write_slot(oldArena,old,0,7n),0);assert.equal(e.close_receipt(nowArena,now),1);assert.equal(e.trim_one(),64);assert.equal(e.audit(),1);
assert.equal(e.memory.buffer.byteLength,mem);
console.log(`STABLE_WASM_REPLAY_PASS profiles=${profiles} operations=${operations} imports=0 memory_bytes=${mem} incarnation=pass`);
