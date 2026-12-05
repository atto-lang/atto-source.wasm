import test from 'node:test';
import assert from 'node:assert/strict';
import {create_virtual_timer_host as clock} from '../src/virtual-timer-host.mjs';
import {createTimeJspiBoundary} from '../src/stdlib-time-jspi.mjs';
class FakeSuspending {constructor(fn){return fn;}}
const M=(1n<<63n)-1n,MS=1000000n;
test('stable deadline then admission order, capacity, cancellation, replay',()=>{
 function run(){
  const c=clock({capacity:3}),seen=[];
  const a=c.arm_at(5n,()=>seen.push('a'));
  const b=c.arm_at(3n,()=>seen.push('b'));
  const d=c.arm_at(3n,()=>seen.push('d'));
  assert.throws(()=>c.arm_at(0n,()=>{}),/Capacity/);
  assert.equal(c.cancel(a),true);assert.equal(c.cancel(a),false);
  const e=c.arm_at(3n,()=>seen.push('e'));
  assert.equal(c.advance_to(2n).length,0);
  assert.deepEqual(c.advance_to(3n,0),[]);
  const first=c.advance_to(3n,1),rest=c.advance_to(7n,2);
  assert.deepEqual([...first,...rest].map(x=>x.id),[b,d,e]);
  assert.deepEqual(seen,['b','d','e']);assert.equal(c.pending,0);
  assert.throws(()=>c.advance_to(6n),/Regression/);
  return [...first,...rest];
 }
 assert.deepEqual(run(),run());
});
test('bounded same-time rearm, reentry and exception retirement',()=>{
 const c=clock({capacity:1});let count=0;
 const callback=()=>{count++;assert.throws(()=>c.advance_to(0n),/Reentrant/);c.arm_at(0n,callback);};
 c.arm_at(0n,callback);
 assert.equal(c.advance_to(0n,3).length,3);assert.equal(count,3);assert.equal(c.pending,1);
 const r=c.advance_to(0n,1);assert.equal(r[0].id,4n);
 assert.equal(c.cancel(5n),true);
 const id=c.arm_at(0n,()=>{throw Error('callback error');});
 assert.throws(()=>c.advance_to(0n),/callback error/);
 assert.equal(c.cancel(id),false);assert.equal(c.pending,0);
 const near=clock({epoch:M});assert.throws(()=>near.schedule(()=>{},1),/Overflow/);
 assert.equal(near.pending,0);assert.throws(()=>near.advance_to(M+1n),/InvalidVirtualTime/);
});
test('actual host interval advances virtual time without wall-clock sleep',async()=>{
 const c=clock(),h=createTimeJspiBoundary({Suspending:FakeSuspending,now_ns:c.now_ns,register:c.schedule,unregister:c.cancel});
 const i=h.phase_locked_interval(10n*MS);
 let p=i.next();
 assert.equal(c.advance_to(9n*MS).length,0);
 assert.equal(c.advance_to(10n*MS).length,1);
 assert.deepEqual(await p,{index:1n,skipped:0n,release_ns:10n*MS});
 p=i.next();c.advance_to(45n*MS);
 assert.deepEqual(await p,{index:4n,skipped:2n,release_ns:40n*MS});
 const j=h.phase_locked_interval(MS);
 p=j.next();h.close();await assert.rejects(p,/TimeHostClosed/);
 assert.equal(c.pending,0);assert.equal(h.pending,0);
});
