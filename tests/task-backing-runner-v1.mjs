import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTaskBackingRunner} from '../src/task-backing-runner-v1.mjs';
const mods=process.argv.slice(2).map(p=>new WebAssembly.Module(readFileSync(p)));
assert.equal(mods.length,16);
let cases=0,cancel=0,done=0;
const bank=createTaskBackingRunner(2);
for(let n=0;n<16;n++)for(let rep=0;rep<16;rep++){
 const a=bank.open(mods[n]),b=bank.open(mods[(n+1)%16]);assert(a&&b);
 assert.equal(bank.open(mods[n]),null);assert.deepEqual(bank.snapshot(),[32n]);
 let p=a.start();assert.equal(p.status,'pending');assert.equal(p.delay,BigInt(n));assert(a.backingNonzero());
 assert.equal(a.start(),null);assert.equal(a.resume({}),null);
 const q=b.start();assert.equal(q.status,'pending');assert.equal(a.resume(q.ticket),null);
 assert(b.stop());assert(!b.stop());assert.deepEqual(bank.snapshot(),[16n]);assert.equal(b.resume(q.ticket),null);
 const peer=bank.open(mods[n]);assert(peer&&peer.stop());assert.deepEqual(bank.snapshot(),[16n]);
 if(rep%2===0){assert(a.stop());assert.equal(a.resume(p.ticket),null);assert.equal(a.state(),'cancelled');cancel++;}
 else{
  const old=p.ticket;p=a.resume(p.ticket);assert.equal(p.status,'pending');assert.equal(p.delay,1n);assert.equal(a.resume(old),null);
  const last=p.ticket;assert.deepEqual(a.resume(last),{status:'done',value:BigInt(n*3+42)});
  assert.equal(a.resume(last),null);assert.equal(a.state(),'done');done++;
 }
 assert.deepEqual(bank.snapshot(),[0n]);cases++;
}
assert.equal(cases,256);assert.equal(cancel,128);assert.equal(done,128);
console.log('HOST_TASK_BACKING_PASS modules=16 histories=256 cancelled=128 completed=128');
