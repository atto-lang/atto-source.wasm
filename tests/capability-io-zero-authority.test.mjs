import test from "node:test";
import assert from "node:assert/strict";
import {compileAdmittedCoreGuest} from "../src/guest-admission.mjs";
import {validateCoreOptions} from "../src/validate-core-options.mjs";

// Invalid bytes demonstrate that denial happens before byte compilation.
const BAD_GUEST = Uint8Array.of(0);
test("no ignored guest broker, unsafe, host-import or network capability option", () => {
  for (const key of ["guestFileIo", "unsafe", "ffi", "capabilityIoBroker",
                     "hostCapabilities", "networkPermission", "allowActorIo",
                     "nativeSocket", "actorPermissions", "untrustedBroker"])
    for (const value of [true,false,0,null])
      assert.throws(() => compileAdmittedCoreGuest(BAD_GUEST, {[key]:value}),
        /unknown core-guest admission options|unsupported zero-capability/);
});
test("only strict zero capability values reach byte validation", () => {
  for (const [key,bad] of [["guestNetworkIo",0],["guestNetworkIo","false"],
    ["nioReactors",false],["nioReactors","0"],["actorPhysicalTurns",1],["hardRealtime",0]])
    assert.throws(() => compileAdmittedCoreGuest(BAD_GUEST,{[key]:bad}),
      /WASM guest NIO|reactor threads|physical source actor|hard-real-time/);
  assert.throws(() => compileAdmittedCoreGuest(BAD_GUEST,{
    guestNetworkIo:false,nioReactors:0,actorPhysicalTurns:0,hardRealtime:false}),
    /maximum module|Wasm|WebAssembly|magic|header|bytes/i);
});
test("inherited settings, accessors and symbols cannot hide capabilities", () => {
  assert.throws(() => compileAdmittedCoreGuest(BAD_GUEST,Object.create({guestNetworkIo:true})),/inherited/);
  let getters=0;
  const getter={};
  Object.defineProperty(getter,"guestNetworkIo",{get(){getters++;return true},enumerable:true});
  assert.throws(() => compileAdmittedCoreGuest(BAD_GUEST,getter),/accessor/);
  assert.equal(getters,0);
  assert.throws(() => compileAdmittedCoreGuest(BAD_GUEST,{[Symbol("net")]:true}),/unsupported zero-capability/);
});
test("proxy options are denied before get, descriptor, or prototype traps", () => {
  let traps=0;
  const hostile=new Proxy({guestNetworkIo:false},{
    get(){traps++;throw Error("get trap");},
    getOwnPropertyDescriptor(){traps++;throw Error("descriptor trap");},
    ownKeys(){traps++;throw Error("ownKeys trap");},
    getPrototypeOf(){traps++;throw Error("prototype trap");}
  });
  assert.throws(()=>compileAdmittedCoreGuest(BAD_GUEST,hostile),/proxies are forbidden/);
  assert.throws(()=>validateCoreOptions(hostile,null),/proxies are forbidden/);
  assert.equal(traps,0);
});
test("validated plain data is a single independent null-prototype snapshot",()=>{
  const options={guestNetworkIo:false};
  const clean=validateCoreOptions(options,["guestNetworkIo"]);
  options.guestNetworkIo=true;
  assert.equal(clean.guestNetworkIo,false);
  assert.equal(Object.getPrototypeOf(clean),null);
});
