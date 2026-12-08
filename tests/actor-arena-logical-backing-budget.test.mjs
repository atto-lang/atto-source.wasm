import test from 'node:test';
import assert from 'node:assert/strict';
const OriginalMemory=WebAssembly.Memory, memories=[];
let fail=false, attempts=0;
WebAssembly.Memory=new Proxy(OriginalMemory,{construct(target,args){
 attempts++;
 if(fail){fail=false;throw new RangeError('injected backing failure');}
 const m=Reflect.construct(target,args);memories.push(m);return m;
}});
let ActorArena,createActorBackingBudget;
try{({ActorArena,createActorBackingBudget}=await import('../src/actor-arena.mjs?logical-budget'));}
finally{WebAssembly.Memory=OriginalMemory;}
const zero=m=>new Uint8Array(m.buffer).every(b=>b===0);
test('shared logical page budget preserves peers and waits for retirement pins',()=>{
 const start=memories.length,budget=createActorBackingBudget(4n,2n,4);
 const balance=(a,b)=>assert.deepEqual(budget.snapshot(),[BigInt(a),BigInt(b)]);
 const actor=id=>new ActorArena({actorId:id,incarnation:1,backingBudget:budget});
 fail=true;assert.throws(()=>actor(1),/injected backing failure/);balance(0,0);
 const a=actor(1),b=actor(2);balance(4,0);
 let prior=attempts;assert.throws(()=>actor(3),/backing budget exhausted/);assert.equal(attempts,prior);
 assert.throws(()=>new ActorArena({actorId:3,incarnation:1,backingBudget:{}}),/invalid actor backing budget/);
 let ta=a.beginTurn(),tb=b.beginTurn();
 const root=a.allocPersistent(ta,2);a.write(ta,root,Uint8Array.of(7,8));
 const pin=a.pinLifetime(ta);
 fail=true;assert.throws(()=>a.startStack(ta),/injected backing failure/);
 balance(4,0);assert.equal(a.stackExecutionCount,0);
 assert.deepEqual(a.read(ta,root),Uint8Array.of(7,8));
 const ea=a.startStack(ta),fa=a.pushStackFrame(ta,ea,2);
 a.writeStackFrame(ta,ea,fa,Uint8Array.of(9,10));a.suspendStack(ta,ea);a.endTurn(ta);
 const eb=b.startStack(tb),fb=b.pushStackFrame(tb,eb,2);
 b.writeStackFrame(tb,eb,fb,Uint8Array.of(11,12));b.suspendStack(tb,eb);b.endTurn(tb);
 balance(4,2);ta=a.beginTurn();prior=attempts;
 assert.throws(()=>a.startStack(ta),/backing budget exhausted/);assert.equal(attempts,prior);a.endTurn(ta);
 const [am,bm,as,bs]=memories.slice(start);
 for(const m of [am,bm,as,bs])m.grow(0);
 a.retire();balance(4,2);assert.equal(a.pendingLifetimePins,1);
 assert(!zero(am));assert(!zero(as));assert(!zero(bs));
 tb=b.beginTurn();b.cancelStack(tb,eb);balance(4,1);assert(zero(bs));b.endTurn(tb);
 a.releaseLifetimePin(pin);balance(2,0);assert(zero(am));assert(zero(as));
 a.releaseLifetimePin(pin);a.retire();balance(2,0);
 b.retire();balance(0,0);assert(zero(bm));
 console.log('ARENA_LOGICAL_BUDGET_PASS root_failure=1 stack_failure=1 peer_retirement=1');
});
test('receipt slots can deny backing without constructing memory',()=>{
 const budget=createActorBackingBudget(2n,8n,1);
 const a=new ActorArena({actorId:4,incarnation:1,backingBudget:budget});
 const t=a.beginTurn(),prior=attempts;
 assert.throws(()=>a.startStack(t),/backing budget exhausted/);
 assert.equal(attempts,prior);assert.deepEqual(budget.snapshot(),[2n,0n]);
 a.endTurn(t);a.retire();assert.deepEqual(budget.snapshot(),[0n,0n]);
 const next=new ActorArena({actorId:5,incarnation:1,backingBudget:budget});next.retire();
 assert.deepEqual(budget.snapshot(),[0n,0n]);
 console.log('ARENA_LOGICAL_SLOT_PASS denials=1 reuse=1');
});
