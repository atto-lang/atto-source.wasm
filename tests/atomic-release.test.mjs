import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {mkdtemp,writeFile,readFile,rm,chmod,mkdir,readdir,rename,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {compileOresToWasm} from "../scripts/compile-ores.mjs";
import {publishAtomicRelease,readAtomicRelease,inspectAtomicReleaseState,AtomicReleaseCommitUncertainError} from "../scripts/atomic-release.mjs";

async function workspace(extension=".ores"){
 const dir=await mkdtemp(join(tmpdir(),"oreslang-atomic-release-"));
 const compiler=join(dir,"compiler.sh"),source=join(dir,"program"+extension);
 const script="#!/bin/sh\ntest \"$1\" = --library-profile=core || exit 91\ncase \"$5\" in *"+extension+") ;; *) echo 'wrong staged source suffix' >&2; exit 92;; esac\nprintf 'target triple = \"wasm32-unknown-unknown\"\\ndefine i64 @main() { ret i64 42 }\\n'\n";
 await writeFile(compiler,script,{mode:0o700});
 await chmod(compiler,0o700);
 await writeFile(source,"pub fnc main(): int { return 42; }\n");
 return {dir,compiler,source,output:join(dir,"guest.wasm")};
}
const execute=bytes=>(new WebAssembly.Instance(new WebAssembly.Module(bytes))).exports.main();
async function cleanup(dir){
 // Test teardown is allowed to remove the root; production release readers
 // never chmod or mutate sealed content.
 const entries=await readdir(dir,{withFileTypes:true});
 for(const entry of entries){
  if(!entry.isDirectory()||!entry.name.endsWith(".releases"))continue;
  const root=join(dir,entry.name);
  for(const sealed of await readdir(root,{withFileTypes:true})){
   if(sealed.isDirectory())await chmod(join(root,sealed.name),0o700);
  }
 }
 await rm(dir,{recursive:true,force:true});
}



test("AttoLang .atto suffix is preserved through the bounded snapshot and compiler invocation",async()=>{
 const w=await workspace(".atto");
 try{
  const r=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const release=await readAtomicRelease(w.output);
  assert.equal(r.publication,"atomic");
  assert.equal(execute(release.wasm),42n);
  assert.equal(release.manifest.producer.sourceSha256,r.sourceSha256);
 }finally{await cleanup(w.dir)}
});

test("Wasm source bridge rejects non-language extensions before compiler execution",async()=>{
 const w=await workspace(".java");
 try{
  await assert.rejects(compileOresToWasm({...w,environment:"browser"}),
   /source file must use canonical \.atto or legacy \.ores extension/);
 }finally{await cleanup(w.dir)}
});

test("Wasm source bridge rejects a caller-supplied .atto leaf symlink",async()=>{
 const w=await workspace(".atto");
 try{
  const target=join(w.dir,"actual-source.atto");
  await rename(w.source,target);
  await symlink(target,w.source);
  await assert.rejects(
   compileOresToWasm({...w,environment:"browser",publication:"atomic"}),
   /symlink or special input file is forbidden/
  );
 }finally{await cleanup(w.dir)}
});

test("atomic compilation publishes verified release, never partial legacy paths",async()=>{
 const w=await workspace();
 try{
  const r=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const release=await readAtomicRelease(w.output);
  assert.equal(r.publication,"atomic");
  assert.equal(r.releaseSha256,release.releaseSha256);
  assert.equal(execute(release.wasm),42n);
  assert.equal(release.manifest.producer.sourceSha256,r.sourceSha256);
  assert.equal(release.provenance.wasmSha256,r.wasmSha256);
  await assert.rejects(readFile(w.output),/ENOENT/);
  await assert.rejects(readFile(w.output+".artifact.json"),/ENOENT/);
  await assert.rejects(readFile(w.output+".provenance.json"),/ENOENT/);
  const dirs=await readdir(w.output+".releases");
  assert.deepEqual(dirs,[r.releaseSha256]);
 }finally{await cleanup(w.dir)}
});

test("failed recompile cannot advance previous release pointer",async()=>{
 const w=await workspace();
 try{
  await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const before=await readFile(w.output+".current.json");
  const bad=join(w.dir,"broken.sh");
  await writeFile(bad,"#!/bin/sh\nexit 42\n",{mode:0o700});
  await assert.rejects(compileOresToWasm({...w,compiler:bad,
   environment:"browser",publication:"atomic"}),/command failed/);
  assert.deepEqual(await readFile(w.output+".current.json"),before);
  assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
 }finally{await cleanup(w.dir)}
});

test("concurrent verified publishers share the complete release, not partial sidecars",async()=>{
 const w=await workspace();
 try{
  const runs=await Promise.all(Array.from({length:3},()=>compileOresToWasm({
   ...w,environment:"browser",publication:"atomic"
  })));
  assert.equal(new Set(runs.map(x=>x.releaseSha256)).size,1);
  assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
  assert.deepEqual((await readdir(w.output+".releases")).sort(),[runs[0].releaseSha256]);
 }finally{await cleanup(w.dir)}
});

test("tampered sealed bytes and forged current pointers fail closed",async()=>{
 const w=await workspace();
 try{
  const r=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const release=await readAtomicRelease(w.output);
  const path=join(release.directory,"provenance.json");
  await chmod(path,0o600);
  await writeFile(path,'{"wasmSha256":"0"}\n');
  await assert.rejects(readAtomicRelease(w.output),/release content mutated/);
  await assert.rejects(publishAtomicRelease({
   output:w.output,wasm:release.wasm,manifest:release.manifest,provenance:release.provenance
  }),/release content mutated/);
  await chmod(w.output+".current.json",0o600);
  await writeFile(w.output+".current.json",JSON.stringify({
   schemaVersion:1,releaseSha256:"0".repeat(64)
  })+"\n");
  await assert.rejects(readAtomicRelease(w.output));
  assert.match(r.releaseSha256,/^[0-9a-f]{64}$/);
 }finally{await cleanup(w.dir)}
});

test("corrupt staged metadata never publishes a pointer",async()=>{
 const w=await workspace();
 try{
  await assert.rejects(publishAtomicRelease({
   output:w.output,wasm:Uint8Array.from([0,97,115,109,1,0,0,0]),
   provenance:{wasmSha256:"0".repeat(64)}
  }),/invalid provenance digest/);
  await assert.rejects(readFile(w.output+".current.json"),/ENOENT/);
  assert.equal((await readdir(w.dir)).some(x=>x.startsWith(".oreslang-pointer-")),false);
 }finally{await cleanup(w.dir)}
});

test("atomic publisher refuses coexistence with stale legacy sidecars",async()=>{
 const w=await workspace();
 try{
  await compileOresToWasm({...w,environment:"browser",publication:"legacy"});
  await assert.rejects(compileOresToWasm({
   ...w,environment:"browser",publication:"atomic"
  }),/legacy and atomic artifact publications cannot share/);
  await assert.rejects(readFile(w.output+".current.json"),/ENOENT/);
 }finally{await cleanup(w.dir)}
});

test("legacy publisher refuses coexistence with an installed atomic pointer",async()=>{
 const w=await workspace();
 try{
  await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const before=await readFile(w.output+".current.json");
  await assert.rejects(compileOresToWasm({
   ...w,environment:"browser",publication:"legacy"
  }),/legacy and atomic artifact publications cannot share/);
  assert.deepEqual(await readFile(w.output+".current.json"),before);
  assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
 }finally{await cleanup(w.dir)}
});

test("competing distinct verified source releases never mix metadata",async()=>{
 const w=await workspace();
 try{
  const other=join(w.dir,"other.ores");
  await writeFile(other,"pub fnc main(): int { return 40 + 2; }\n");
  const [first,second]=await Promise.all([
   compileOresToWasm({...w,environment:"browser",publication:"atomic"}),
   compileOresToWasm({...w,source:other,environment:"browser",publication:"atomic"})
  ]);
  assert.notEqual(first.releaseSha256,second.releaseSha256);
  const published=await readAtomicRelease(w.output);
  assert.ok([first.releaseSha256,second.releaseSha256].includes(published.releaseSha256));
  assert.ok([first.sourceSha256,second.sourceSha256].includes(published.provenance.sourceSha256));
  assert.equal(published.manifest.producer.sourceSha256,published.provenance.sourceSha256);
  assert.equal(execute(published.wasm),42n);
 }finally{await cleanup(w.dir)}
});

test("signed matching hashes alone cannot admit malformed or incompatible Wasm",async()=>{
 const w=await workspace();
 try{
  const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
  const invalid=Uint8Array.from([0,97,115,109,1,0,0,0,5]);
  const i32=Uint8Array.from([
   0,97,115,109,1,0,0,0,1,5,1,0x60,0,1,0x7f,
   3,2,1,0,5,4,1,1,1,2,
   7,17,2,4,109,97,105,110,0,0,6,109,101,109,111,114,121,2,0,
   10,6,1,4,0,0x41,42,0x0b
  ]);
  assert.ok(WebAssembly.validate(i32), 'ABI-negative fixture must be valid Wasm with exported bounded memory');
  for(const [bytes,message] of [[invalid,/invalid executable Wasm/],
    [i32,/invalid core i64 entry ABI/]]){
   const h=sha(bytes);
   const producer={schemaVersion:1,kind:"llvm-ores-to-wasm32-core-experimental",
     compilerSha256:"1".repeat(64),sourceSha256:"2".repeat(64),
     llvmIrSha256:"3".repeat(64),wasmSha256:h,
     wasmBytes:bytes.length,exportName:"main"};
   await assert.rejects(publishAtomicRelease({output:w.output,
     wasm:bytes,provenance:producer}),message);
   await assert.rejects(readFile(w.output+".current.json"),/ENOENT/);
  }
 }finally{await cleanup(w.dir)}
});

test("browser manifest cannot downgrade memory or request host capabilities",async()=>{
 const w=await workspace();
 try{
  const published=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const release=await readAtomicRelease(w.output);
  const pointer=await readFile(w.output+".current.json");
  for(const manifest of [
    {...release.manifest,memory:{maximumPages:3}},
    {...release.manifest,requiredCapabilities:["net"]},
    {...release.manifest,entry:"other"},
    {...release.manifest,imports:[{module:"env",name:"host"}]}
  ]){
   await assert.rejects(publishAtomicRelease({output:w.output,
     wasm:release.wasm,manifest,provenance:release.provenance}),
     /inconsistent manifest provenance/);
   assert.deepEqual(await readFile(w.output+".current.json"),pointer);
  }
  assert.equal(published.releaseSha256,(await readAtomicRelease(w.output)).releaseSha256);
 }finally{await cleanup(w.dir)}
});

test("racing legacy and atomic publishers cannot commit both formats",async()=>{
 const w=await workspace();
 try{
  const outcome=await Promise.allSettled([
   compileOresToWasm({...w,environment:"browser",publication:"atomic"}),
   compileOresToWasm({...w,environment:"browser",publication:"legacy"})
  ]);
  assert.equal(outcome.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(outcome.filter(x=>x.status==="rejected").length,1);
  assert.match(String(outcome.find(x=>x.status==="rejected").reason),
    /legacy and atomic artifact publications cannot share/);
  if(outcome[0].status==="fulfilled"){
   assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
   await assert.rejects(readFile(w.output),/ENOENT/);
  }else{
   assert.equal(execute(await readFile(w.output)),42n);
   await assert.rejects(readFile(w.output+".current.json"),/ENOENT/);
  }
  await assert.rejects(readFile(w.output+".publication.lock"),/ENOENT/);
 }finally{await cleanup(w.dir)}
});

test("an existing publication lock fails closed instead of stealing it",async()=>{
 const w=await workspace();
 try{
  await mkdir(w.output+".publication.lock");
  await assert.rejects(
   compileOresToWasm({...w,publication:"atomic",environment:"browser"}),
   /artifact publication lock unavailable/
  );
  await assert.rejects(readFile(w.output+".current.json"),/ENOENT/);
 }finally{await cleanup(w.dir)}
});

test("crash recovery reports orphaned stage without deleting it",async()=>{
 const w=await workspace();
 try{
  const stage=join(w.output+".releases",".staging-abandoned");
  await mkdir(stage,{recursive:true});
  await writeFile(join(stage,"guest.wasm"),"incomplete");
  const report=await inspectAtomicReleaseState(w.output);
  assert.equal(report.current,null);
  assert.deepEqual(report.staging,[".staging-abandoned"]);
  assert.deepEqual(report.unreferenced,[]);
  assert.equal((await readFile(join(stage,"guest.wasm"),"utf8")),"incomplete");
  const release=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const next=await inspectAtomicReleaseState(w.output);
  assert.equal(next.current,release.releaseSha256);
  assert.deepEqual(next.staging,[".staging-abandoned"]);
  assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
 }finally{await cleanup(w.dir)}
});

test("recovery retains previous valid releases while pointer selects new one",async()=>{
 const w=await workspace();
 try{
  const first=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const changed=join(w.dir,"changed.ores");
  await writeFile(changed,"pub fnc main(): int { return 41 + 1; }\n");
  const second=await compileOresToWasm({...w,source:changed,environment:"browser",publication:"atomic"});
  const report=await inspectAtomicReleaseState(w.output);
  assert.equal(report.current,second.releaseSha256);
  assert.deepEqual(report.unreferenced,[first.releaseSha256]);
  assert.deepEqual(report.invalid,[]);
  assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
  const releaseNames=await readdir(w.output+".releases");
  assert.ok(releaseNames.includes(first.releaseSha256));
  assert.ok(releaseNames.includes(second.releaseSha256));
 }finally{await cleanup(w.dir)}
});

test("duplicate-key or noncanonical current pointer never selects a release",async()=>{
 const w=await workspace();
 try{
  const release=await compileOresToWasm({...w,publication:"atomic",environment:"browser"});
  const pointer=w.output+".current.json";
  const canonical=await readFile(pointer,"utf8");
  await chmod(pointer,0o600);
  for(const malformed of [
   JSON.stringify({schemaVersion:1,releaseSha256:"0".repeat(64),
      other:"unexpected"})+"\n",
   '{"schemaVersion":1,"releaseSha256":"'+release.releaseSha256+
     '","releaseSha256":"'+release.releaseSha256+'"}\n',
   JSON.stringify({releaseSha256:release.releaseSha256,schemaVersion:1})+"\n"
  ]){
   await writeFile(pointer,malformed);
   await assert.rejects(readAtomicRelease(w.output));
  }
  await writeFile(pointer,canonical);
  assert.equal((await readAtomicRelease(w.output)).releaseSha256,release.releaseSha256);
 }finally{await cleanup(w.dir)}
});


test("failure before pointer rename keeps the previous release selected",async()=>{
 const w=await workspace();
 try{
  const first=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const alternateSource=join(w.dir,"next-source.ores");
  await writeFile(alternateSource,"pub fnc main(): int { return 40 + 2; }\n");
  const secondOutput=join(w.dir,"alternate.wasm");
  await compileOresToWasm({...w,source:alternateSource,output:secondOutput,
    environment:"browser",publication:"atomic"});
  const alt=await readAtomicRelease(secondOutput);
  assert.notEqual(first.releaseSha256,alt.releaseSha256);
  const prior=await readFile(w.output+".current.json");
  await assert.rejects(publishAtomicRelease({
   output:w.output,wasm:alt.wasm,manifest:alt.manifest,provenance:alt.provenance,
   __testAfterReleaseInstall:()=>{throw Error("simulated pre-pointer failure")}
  }),/simulated pre-pointer failure/);
  assert.deepEqual(await readFile(w.output+".current.json"),prior);
  const inventory=await inspectAtomicReleaseState(w.output);
  assert.equal(inventory.current,first.releaseSha256);
  assert.ok(inventory.unreferenced.includes(alt.releaseSha256));
 }finally{await cleanup(w.dir)}
});

test("post-rename sync failure reports uncertain commit, never ordinary abort",async()=>{
 const w=await workspace();
 try{
  const first=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const altSource=join(w.dir,"alt.ores");
  await writeFile(altSource,"pub fnc main(): int { return 41 + 1; }\n");
  const altOutput=join(w.dir,"alt.wasm");
  await compileOresToWasm({...w,source:altSource,output:altOutput,
    environment:"browser",publication:"atomic"});
  const second=await readAtomicRelease(altOutput);
  assert.notEqual(first.releaseSha256,second.releaseSha256);
  await assert.rejects(publishAtomicRelease({
   output:w.output,wasm:second.wasm,manifest:second.manifest,
   provenance:second.provenance,
   __testAfterPointerRename:()=>{throw Error("simulated pointer-parent fsync failure")}
  }),error=>{
   assert.ok(error instanceof AtomicReleaseCommitUncertainError);
   assert.equal(error.code,"ATOMIC_RELEASE_COMMIT_UNCERTAIN");
   assert.equal(error.releaseSha256,second.releaseSha256);
   assert.equal(error.pointer,w.output+".current.json");
   assert.equal(error.mayBePublished,true);
   assert.match(String(error.cause),/simulated pointer-parent fsync failure/);
   return true;
  });
  // The pointer was visible despite the returned error. A caller must inspect,
  // not assume rollback or retry a non-idempotent external side effect.
  assert.equal((await readAtomicRelease(w.output)).releaseSha256,second.releaseSha256);
  assert.equal(execute((await readAtomicRelease(w.output)).wasm),42n);
 }finally{await cleanup(w.dir)}
});


test("cleanup failure after durable commit returns success with explicit warning",async()=>{
 const w=await workspace();
 try{
  const baseline=await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const previous=(await readFile(w.output+".current.json")).toString("utf8");
  const checked=await readAtomicRelease(w.output);
  const result=await publishAtomicRelease({
   output:w.output,wasm:checked.wasm,
   manifest:checked.manifest,provenance:checked.provenance,
   __testBeforeCleanup:()=>{throw Error("injected temporary-directory cleanup failure")}
  });
  assert.equal(result.releaseSha256,baseline.releaseSha256);
  assert.equal(result.cleanupWarning.code,"ATOMIC_RELEASE_POST_COMMIT_CLEANUP_FAILED");
  assert.match(result.cleanupWarning.message,/injected temporary-directory cleanup failure/);
  assert.equal((await readFile(w.output+".current.json")).toString("utf8"),previous);
  assert.equal((await readAtomicRelease(w.output)).releaseSha256,baseline.releaseSha256);
  const inventory=await inspectAtomicReleaseState(w.output);
  assert.equal(inventory.current,baseline.releaseSha256);
  assert.ok(inventory.staging.some(name=>name.startsWith(".staging-")));
 }finally{await cleanup(w.dir)}
});

test("atomic current pointer rejects symlinks, including ones with authentic bytes",async()=>{
 const w=await workspace();
 try{
  await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const pointer=w.output+".current.json",moved=pointer+".original";
  await rename(pointer,moved);
  await symlink(moved,pointer);
  await assert.rejects(readAtomicRelease(w.output),/invalid JSON file|invalid file|ELOOP/);
 }finally{await cleanup(w.dir)}
});

test("atomic current pointer denies files over the metadata byte budget",async()=>{
 const w=await workspace();
 try{
  await compileOresToWasm({...w,environment:"browser",publication:"atomic"});
  const pointer=w.output+".current.json";
  await chmod(pointer,0o600);
  await writeFile(pointer,Buffer.alloc(16385,0x20));
  await assert.rejects(readAtomicRelease(w.output),/invalid file|invalid JSON file/);
 }finally{await cleanup(w.dir)}
});

test("atomic publisher rejects otherwise valid Wasm with an additional function export",async()=>{
 const w=await workspace();
 try{
  const output=join(w.dir,"extra-guest.wasm");
  const ir='target triple = "wasm32-unknown-unknown"\n'+
   'define i64 @main() { ret i64 42 }\n'+
   'define i64 @other() { ret i64 7 }\n';
  const args=["--target=wasm32","-x","ir","-Oz","-nostdlib",
   "-Wl,--no-entry","-Wl,--export=main","-Wl,--export=other",
   "-Wl,--initial-memory=131072","-Wl,--max-memory=131072",
   "-o",output,"-"];
  const result=spawnSync(process.env.CLANG||"clang",args,{
   input:ir,encoding:"utf8",timeout:30000,maxBuffer:4*1024*1024
  });
  assert.equal(result.status,0,result.stderr||result.error?.message);
  const wasm=await readFile(output);
  assert.ok(WebAssembly.Module.exports(new WebAssembly.Module(wasm))
   .some(exp=>exp.name==="other"&&exp.kind==="function"));
  const digest=createHash("sha256").update(wasm).digest("hex");
  const provenance={
   schemaVersion:1,kind:"llvm-ores-to-wasm32-core-experimental",
   compilerSha256:"a".repeat(64),sourceSha256:"b".repeat(64),
   llvmIrSha256:"c".repeat(64),wasmSha256:digest,
   wasmBytes:wasm.length,exportName:"main"
  };
  const publication=join(w.dir,"reject-extra.wasm");
  await assert.rejects(publishAtomicRelease({
   output:publication,wasm,provenance
  }),/unexpected guest exports/);
  await assert.rejects(readAtomicRelease(publication),/ENOENT/);
 }finally{await cleanup(w.dir)}
});
