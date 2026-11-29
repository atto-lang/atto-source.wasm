import test from "node:test";
import assert from "node:assert/strict";
import {rejectUnsupportedActorThreadSource} from "../src/actor-max-threads-source-policy.mjs";
import {compileOresToWasm,rejectUnsupportedModelSource,rejectUnsupportedStateContainerVirtualActorSource} from "../scripts/compile-ores.mjs";
import {mkdtemp, writeFile, stat, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const bytes = s => new TextEncoder().encode(s);

test("Wasm rejects unsupported nominal state, grain and CONTROL declarations",()=>{
  const prefixes=[
    "state container", "grain", "supervisor", "scheduler",
    "mailman", "proxy actor", "model", "protocol", "service"
  ];
  for (const kind of prefixes) {
    for (const spelling of ["define "+kind, "define pub "+kind]) {
      const src=spelling+" Demo as\nend\n";
      const gate=kind==="state container"?rejectUnsupportedStateContainerVirtualActorSource:kind==="model"?rejectUnsupportedModelSource:rejectUnsupportedActorThreadSource;
      assert.throws(()=>gate(bytes(src)),
        /WASM DECL_KIND_UNSUPPORTED|STATE_CONTAINER_BACKEND_UNSUPPORTED|MODEL_LOWERING_UNSUPPORTED|source supervisor unsupported/,src);
    }
  }
});
test("Wasm rejects actor modifiers but delegates ordinary enum syntax to the native compiler",()=>{
  for(const head of [
    "define actor", "define pub actor", "pub define actor",
    "define shared actor", "define untrusted actor", "define isoactor",
    "define http actor", "define serial http actor",
    "define unary http actor", "define websocket actor"
  ]){
    assert.throws(()=>rejectUnsupportedActorThreadSource(bytes(head+" A as end")),
      /source actor execution unsupported/,head);
  }
  for(const head of ["define enum", "define pub enum", "pub define enum"]){
    assert.doesNotThrow(()=>rejectUnsupportedActorThreadSource(bytes(head+" Variant as end")),head);
    assert.throws(()=>rejectUnsupportedActorThreadSource(bytes(head+" MaxActorThreads as end")),/MaxActorThreads/,head);
  }
});

test("Wasm fail-closed words in comments and quoted strings do not grant policy evidence",()=>{
  const source=`fnc main():int {
    // define state container Fake as end
    /* define grain Ghost as end
       /* define supervisor Hidden as end */ */
    const description = "define model Wrong as end";
    const example = 'define protocol Fake as end';
    return 7;
  }`;
  assert.doesNotThrow(()=>rejectUnsupportedActorThreadSource(bytes(source)));
});
test("Wasm ordinary scalar input and contextual identifier names remain accepted by preflight",()=>{
  for (const src of [
    "pub fnc main():int{return 7;}",
    "fnc grain(int model):int{return model;}",
    "fnc state(int container):int{return container;}",
    "fnc supervisor(int grain):int{return grain;}"
  ]) assert.doesNotThrow(()=>rejectUnsupportedActorThreadSource(bytes(src)));
});
test("Wasm cannot confuse comments, malformed UTF8 and state-container declarations",()=>{
  assert.throws(()=>rejectUnsupportedStateContainerVirtualActorSource(bytes("define /* gap */ state container K as end")),
    /STATE_CONTAINER_BACKEND_UNSUPPORTED/);
  assert.throws(()=>rejectUnsupportedStateContainerVirtualActorSource(bytes("define state container X extends Object as end")),
    /STATE_CONTAINER_BACKEND_UNSUPPORTED/);
  assert.throws(()=>rejectUnsupportedActorThreadSource(new Uint8Array([0xff])),/encoded|valid/i);
});

test("Wasm bridge never executes compiler or publishes artifact for unlowered declarations",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"ores-wasm-nominal-"));
  try {
    const source=join(dir,"guest.ores"),compiler=join(dir,"compiler.sh");
    const output=join(dir,"guest.wasm"),invoked=join(dir,"compiler-invoked");
    await writeFile(compiler,
      '#!/bin/sh\nprintf invoked > "'+invoked+'"\nexit 41\n',
      {mode:0o700});
    for(const kind of [
      "define state container Guard as end",
      "define grain User as end",
      "define supervisor Root as end",
      "define model M as end",
      "define untrusted actor Worker as end",
      "define pub scheduler Runtime as end"
    ]){
      await writeFile(source,kind+"\n");
      await assert.rejects(compileOresToWasm({compiler,source,output}),
        /WASM DECL_KIND_UNSUPPORTED|source actor execution unsupported|STATE_CONTAINER_BACKEND_UNSUPPORTED|MODEL_LOWERING_UNSUPPORTED|source supervisor unsupported/,kind);
      await assert.rejects(stat(invoked),/ENOENT/,
        "compiler executable was started before source admission");
      await assert.rejects(stat(output),/ENOENT/,
        "failed declaration published a wasm artifact");
    }
  } finally {await rm(dir,{recursive:true,force:true})}
});
