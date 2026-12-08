import assert from 'node:assert/strict';
// Test-only fault seam: capture actual native memory and inject a one-shot
// scrub failure through the trusted function captured on module import.
const Memory=WebAssembly.Memory, fill=Uint8Array.prototype.fill;
const memories=[];let failBuffer=null, failures=0;
WebAssembly.Memory=new Proxy(Memory,{construct(target,args){
 const m=Reflect.construct(target,args);memories.push(m);return m;
}});
Uint8Array.prototype.fill=function(...args){
 if(this.buffer===failBuffer){failBuffer=null;failures++;throw Error('injected scrub failure');}
 return Reflect.apply(fill,this,args);
};
let ActorArena,createActorBackingBudget;
try {({ActorArena,createActorBackingBudget}=await import('../src/actor-arena.mjs?partial-retirement'));}
finally {WebAssembly.Memory=Memory;Uint8Array.prototype.fill=fill;}
const zero=m=>new Uint8Array(m.buffer).every(x=>x===0);
for(const target of ['root','second-stack']){
 for(let round=0;round<32;round++){
  memories.length=0;
  const budget=createActorBackingBudget(4n,3n,5);
  const balance=(r,s)=>assert.deepEqual(budget.snapshot(),[BigInt(r),BigInt(s)]);
  const a=new ActorArena({actorId:1,incarnation:1,backingBudget:budget});
  const b=new ActorArena({actorId:2,incarnation:1,backingBudget:budget});
  const ta=a.beginTurn(),tb=b.beginTurn();
  const ar=a.allocPersistent(ta,1),br=b.allocPersistent(tb,1);
  a.write(ta,ar,Uint8Array.of(11));b.write(tb,br,Uint8Array.of(22));
  const pin=a.pinLifetime(ta);
  const stack=(arena,turn,value)=>{
   const e=arena.startStack(turn),f=arena.pushStackFrame(turn,e,1);
   arena.writeStackFrame(turn,e,f,Uint8Array.of(value));arena.suspendStack(turn,e);
   return e;
  };
  stack(a,ta,31);stack(a,ta,32);stack(b,tb,41);
  a.endTurn(ta);b.endTurn(tb);balance(4,3);
  const [am,bm,as1,as2,bs]=memories;
  assert.equal(memories.length,5);
  for(const m of memories)m.grow(0);
  a.retire();balance(4,3);assert.equal(a.pendingLifetimePins,1);
  assert(!zero(am)&&!zero(as1)&&!zero(as2));
  const before=failures;
  failBuffer=(target==='root'?am:as2).buffer;
  assert.throws(()=>a.releaseLifetimePin(pin),/injected scrub failure/);
  assert.equal(failures,before+1);assert.equal(a.pendingLifetimePins,0);
  assert.throws(()=>a.beginTurn(),/retired/);
  if(target==='root'){
   balance(4,3);assert(!zero(am)&&!zero(as1)&&!zero(as2));
  }else{
   balance(2,2);assert(zero(am)&&zero(as1)&&!zero(as2));
  }
  assert(!zero(bm)&&!zero(bs));
  a.releaseLifetimePin(pin); // duplicate pin release cannot refund or reopen.
  balance(target==='root'?4:2,target==='root'?3:2);
  a.retire();balance(2,1);assert(zero(am)&&zero(as1)&&zero(as2));
  a.retire();balance(2,1);assert(!zero(bm)&&!zero(bs));
  const t=b.beginTurn();assert.deepEqual(b.read(t,br),Uint8Array.of(22));b.endTurn(t);
  b.retire();balance(0,0);assert(zero(bm)&&zero(bs));
 }
}
assert.equal(failures,64);
console.log('ARENA_PARTIAL_RETRY_PASS rounds=64 root_failures=32 stack_failures=32');
