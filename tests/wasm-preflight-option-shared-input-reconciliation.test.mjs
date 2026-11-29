import test from 'node:test';
import assert from 'node:assert/strict';
import {types} from 'node:util';
import {rejectUnsupportedActorThreadSource} from '../src/actor-max-threads-source-policy.mjs';
import {validateCoreOptions} from '../src/validate-core-options.mjs';
import {FrozenTcpSlab} from '../src/frozen-tcp-slab.mjs';
test("proxy source denied without triggering prototype or property traps",()=>{
 let calls=0;const p=new Proxy(Uint8Array.of(1),{getPrototypeOf(){calls++;throw Error("trap")},get(){calls++;throw Error("trap")}});
 assert.throws(()=>rejectUnsupportedActorThreadSource(p),/Proxy/);assert.equal(calls,0);
});
test("option count budget enforced without accessors",()=>{
 const opts=Object.create(null);let reads=0;
 for(let i=0;i<33;i++)Object.defineProperty(opts,"x"+i,{enumerable:true,get(){reads++;throw Error("trap")}});
 assert.throws(()=>validateCoreOptions(opts,null),/key budget/);assert.equal(reads,0);
});
test("captured slab pin authority and shared backing brand cannot be replaced",()=>{
 const original=WeakSet.prototype.has, shared=types.isSharedArrayBuffer;
 const slab=new FrozenTcpSlab(Uint8Array.of(42)),pin=slab.pin();
 try{
  WeakSet.prototype.has=()=>true;types.isSharedArrayBuffer=()=>false;
  assert.throws(()=>slab.readByte({},0),/invalid TCP slab pin/);
  assert.equal(slab.readByte(pin,0),42);
  assert.throws(()=>new FrozenTcpSlab(new Uint8Array(new SharedArrayBuffer(1))),/shared backing/);
 }finally{WeakSet.prototype.has=original;types.isSharedArrayBuffer=shared;}
 slab.retire();slab.releasePin(pin);assert.equal(slab.freed,true);
});
