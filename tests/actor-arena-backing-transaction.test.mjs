import test from 'node:test';
import assert from 'node:assert/strict';
// Test-only capture: the production arena never exposes its backing.
const OriginalMemory=WebAssembly.Memory, memories=[];
let rejectNext=false,denied=0;
WebAssembly.Memory=new Proxy(OriginalMemory,{construct(target,args){
 if(rejectNext){rejectNext=false;denied++;throw new RangeError('injected backing allocation failure');}
 const memory=Reflect.construct(target,args);memories.push(memory);return memory;
}});
let ActorArena;
try{({ActorArena}=await import('../src/actor-arena.mjs?peak-retirement-test'));}
finally{WebAssembly.Memory=OriginalMemory;}
const bytes=m=>new Uint8Array(m.buffer);
const allZero=m=>bytes(m).every(b=>b===0);
test('failed stack backing allocation preserves all suspended roots and admission credits',()=>{
 const start=memories.length,arena=new ActorArena({actorId:601,incarnation:1});
 let turn=arena.beginTurn();
 const root=arena.allocPersistent(turn,4);arena.write(turn,root,Uint8Array.of(1,2,3,4));
 const stacks=[];
 for(let i=0;i<7;i++){
  const execution=arena.startStack(turn),frame=arena.pushStackFrame(turn,execution,4);
  const data=Uint8Array.of(i+1,41,42,43);arena.writeStackFrame(turn,execution,frame,data);
  const ticket=arena.suspendStack(turn,execution);stacks.push({execution,frame,ticket,data});
  arena.endTurn(turn);turn=arena.beginTurn();
 }
 for(let i=0;i<16;i++){
  rejectNext=true;
  assert.throws(()=>arena.startStack(turn),/injected backing allocation failure/);
  assert.equal(arena.stackExecutionCount,7);assert.equal(arena.stackBytesInUse,28);
  assert.deepEqual(arena.read(turn,root),Uint8Array.of(1,2,3,4));
 }
 const execution=arena.startStack(turn),frame=arena.pushStackFrame(turn,execution,4);
 assert.equal(arena.stackExecutionCount,8);assert.equal(arena.stackBytesInUse,32);
 arena.writeStackFrame(turn,execution,frame,Uint8Array.of(99,98,97,96));
 const ticket=arena.suspendStack(turn,execution);stacks.push({execution,frame,ticket,data:Uint8Array.of(99,98,97,96)});
 assert.throws(()=>arena.startStack(turn),/execution quota exhausted/);
 assert.equal(memories.length-start,9);assert.equal(denied,16);
 arena.endTurn(turn);
 for(const s of stacks){
  turn=arena.beginTurn();assert.equal(arena.resumeStack(turn,s.ticket),s.execution);
  assert.deepEqual(arena.readStackFrame(turn,s.execution,s.frame),s.data);
  arena.popStackFrame(turn,s.execution,s.frame);arena.finishStack(turn,s.execution);arena.endTurn(turn);
 }
 assert.equal(arena.stackExecutionCount,0);assert.equal(arena.stackBytesInUse,0);
 arena.retire();for(const m of memories.slice(start))assert.ok(allZero(m));
 console.log('ARENA_STACK_ALLOC_ROLLBACK_PASS failures=16 surviving_stacks=8');
});
test('last of two exact lifetime pins scrubs every suspended backing, not just the main page',()=>{
 const start=memories.length,arena=new ActorArena({actorId:602,incarnation:1});
 let turn=arena.beginTurn();const root=arena.allocPersistent(turn,4);
 arena.write(turn,root,Uint8Array.of(11,12,13,14));
 const p=arena.pinLifetime(turn),q=arena.pinLifetime(turn);
 for(let i=0;i<8;i++){
  const e=arena.startStack(turn),f=arena.pushStackFrame(turn,e,4);
  arena.writeStackFrame(turn,e,f,Uint8Array.of(i+1,77,78,79));
  arena.suspendStack(turn,e);arena.endTurn(turn);turn=arena.beginTurn();
 }
 arena.endTurn(turn);
 const backing=memories.slice(start);assert.equal(backing.length,9);
 // Detach every cached view, including suspended stack views.
 for(const memory of backing){memory.grow(0);assert.ok(!allZero(memory));}
 arena.retire();assert.equal(arena.pendingLifetimePins,2);
 assert.throws(()=>arena.beginTurn(),/retired/);
 arena.releaseLifetimePin(p);arena.releaseLifetimePin(p);
 assert.equal(arena.pendingLifetimePins,1);assert.equal(arena.stackExecutionCount,8);
 assert.throws(()=>arena.releaseLifetimePin(Object.freeze({})),/foreign or unissued/);
 for(const memory of backing)assert.ok(!allZero(memory));
 arena.releaseLifetimePin(q);arena.releaseLifetimePin(q);
 assert.equal(arena.pendingLifetimePins,0);assert.equal(arena.stackExecutionCount,0);
 assert.equal(arena.stackBytesInUse,0);
 for(const memory of backing)assert.ok(allZero(memory));
 arena.retire();
 console.log('ARENA_ALL_BACKING_SCRUB_PASS backings=9 pins=2');
});
