import test from "node:test";
import assert from "node:assert/strict";
import {compileAdmittedCoreGuest} from "../src/guest-admission.mjs";
import {runIsolatedCoreGuest} from "../src/isolated-runner.mjs";
import {validateCoreOptions} from "../src/validate-core-options.mjs";
const denied=/unsupported|unknown|non-enumerable|inherited|accessors|proxies are forbidden/i;
const keys=["tenantId","tenant","isolateId","actorId","permissions","capabilities","wasmtimeStore","actorPlacement","isolation","sandbox","allowNet","allowRead","allowWrite","tenantQuota","actorHeap","actorMailbox","wasmtimeFuel","wasi","physicalActor","workerPermissions"];
test("all tenant authority vectors deny before accessing guest input",async()=>{
 let touches=0;const bytes=new Proxy({}, {get(){touches++;throw Error("guest touched")},getPrototypeOf(){touches++;throw Error("guest touched")},ownKeys(){touches++;throw Error("guest touched")}});
 for(const key of keys)for(const value of [false,null,"tenant-a",0,{}]){
   assert.throws(()=>compileAdmittedCoreGuest(bytes,{[key]:value}),denied,key);
   await assert.rejects(runIsolatedCoreGuest(bytes,{[key]:value}),denied,key);
 }
 assert.equal(touches,0);
});
test("hidden authority, symbol keys, prototype pollution and revoked proxy deny without callbacks",async()=>{
 let touches=0;
 const getter={};Object.defineProperty(getter,"entry",{get(){touches++;throw Error("getter")},enumerable:true});
 const hidden=Object.defineProperty({},"tenantId",{value:1});
 const spoof=Object.defineProperty({},"__proto__",{value:{tenantId:1}});
 const proxy=Proxy.revocable({},{});proxy.revoke();
 for(const options of [getter,hidden,spoof,{[Symbol("tenant")]:1},Object.create({tenantId:1}),proxy.proxy]){
  assert.throws(()=>compileAdmittedCoreGuest(null,options),denied);
  await assert.rejects(runIsolatedCoreGuest(null,options),denied);
 }
 assert.equal(touches,0);
});
test("invalid known primitive values cannot invoke conversion hooks",async()=>{
 let calls=0;const value={[Symbol.toPrimitive](){calls++;throw Error("coercion")},toString(){calls++;throw Error("coercion")}};
 for(const key of ["entry","expectedSha256","maxMemoryPages","maxModuleBytes"]){
  assert.throws(()=>compileAdmittedCoreGuest(null,{[key]:value}));
  await assert.rejects(runIsolatedCoreGuest(null,{[key]:value}));
 }
 assert.equal(calls,0);
});
test("prototype pollution never reaches inherited option getter",async()=>{
 let calls=0;const prior=Object.getOwnPropertyDescriptor(Object.prototype,"entry");let pending;
 try{
  Object.defineProperty(Object.prototype,"entry",{configurable:true,get(){calls++;throw Error("inherited")}});
  assert.throws(()=>compileAdmittedCoreGuest(null,{}),/inherited/);
  pending=runIsolatedCoreGuest(null,{});
 }finally{if(prior)Object.defineProperty(Object.prototype,"entry",prior);else delete Object.prototype.entry}
 await assert.rejects(pending,/inherited/);assert.equal(calls,0);
});
test("validated options remain independent of caller mutations",()=>{
 const original={entry:"main",maxMemoryPages:2};const safe=validateCoreOptions(original,["entry","maxMemoryPages"]);
 original.entry="other";assert.equal(safe.entry,"main");assert.equal(Object.getPrototypeOf(safe),null);
});
test("bad pin rejected before malicious input, valid pin reaches byte validation",async()=>{
 let calls=0;const bytes=new Proxy({},{get(){calls++;throw Error("input")},getPrototypeOf(){calls++;throw Error("input")}});
 for(const pin of ["","deadbeef","F".repeat(64),"z".repeat(64),"a".repeat(65)]){
  assert.throws(()=>compileAdmittedCoreGuest(bytes,{expectedSha256:pin}),/invalid pinned SHA-256/);
  await assert.rejects(runIsolatedCoreGuest(bytes,{expectedSha256:pin}),/invalid pinned SHA-256/);
 }
 assert.equal(calls,0);
 assert.throws(()=>compileAdmittedCoreGuest(null,{expectedSha256:"a".repeat(64)}),/bytes/i);
});
