import {createPhysicalReservationLedger as make} from "../src/physical-reservation-ledger-v1.mjs";
import assert from "node:assert/strict";
import {test} from "node:test";

test("receipt identity and quota survive post-initialization intrinsic mutation",()=>{
 const a=make(5n,2),b=make(5n,2),r=a.reserve(5n),peer=b.reserve(5n);
 const oldFind=Array.prototype.find,oldFrom=Array.from,oldCreate=Object.create;
 const oldFreeze=Object.freeze,oldDefine=Object.defineProperty,oldSafe=Number.isSafeInteger;
 let observed;
 try {
  Array.prototype.find=function(){return this[0];};
  Array.from=()=>{throw Error("mutable Array.from");};
  Object.create=()=>{throw Error("mutable Object.create");};
  Object.freeze=()=>{throw Error("mutable Object.freeze");};
  Object.defineProperty=()=>{throw Error("mutable Object.defineProperty");};
  Number.isSafeInteger=()=>true;
  const fresh=make(5n,2);
  const forged=a.acknowledgeReclaim({});
  const foreign=a.acknowledgeReclaim(peer);
  const before=a.used,denied=a.reserve(1n);
  const settled=a.acknowledgeReclaim(r),next=a.reserve(5n);
  const stale=a.acknowledgeReclaim(r),after=a.used;
  const distinct=next!==r,done=a.acknowledgeReclaim(next);
  const freshReceipt=fresh.reserve(5n),freshDone=fresh.acknowledgeReclaim(freshReceipt);
  let invalid=false;
  try{make(5n,1.5);}catch(e){invalid=e instanceof RangeError;}
  observed=[forged,foreign,before,denied,settled,stale,after,distinct,done,a.used,b.used,freshDone,fresh.used,invalid];
 } finally {
  Array.prototype.find=oldFind;Array.from=oldFrom;Object.create=oldCreate;
  Object.freeze=oldFreeze;Object.defineProperty=oldDefine;Number.isSafeInteger=oldSafe;
 }
 assert.deepEqual(observed,[false,false,5n,null,true,false,5n,true,true,0n,5n,true,0n,true]);
 assert.equal(b.acknowledgeReclaim(peer),true);
});

test("private slot initialization ignores inherited setters and iterators",()=>{
 const old=Object.getOwnPropertyDescriptor(Array.prototype,"0");
 const prior=Object.getOwnPropertyDescriptor(Object.prototype,Symbol.iterator);
 let observed,calls=0;
 try {
  Object.defineProperty(Array.prototype,"0",{configurable:true,set(){calls++;}});
  Object.defineProperty(Object.prototype,Symbol.iterator,{configurable:true,value(){calls++;throw Error("inherited iterator");}});
  const l=make(3n,2),r=l.reserve(3n);
  observed=l.used===3n&&l.acknowledgeReclaim(r)&&l.used===0n;
 } finally {
  if(old)Object.defineProperty(Array.prototype,"0",old);else delete Array.prototype[0];
  if(prior)Object.defineProperty(Object.prototype,Symbol.iterator,prior);else delete Object.prototype[Symbol.iterator];
 }
 assert.equal(observed,true);
 assert.equal(calls,0);
});
