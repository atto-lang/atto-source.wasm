import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from './compile-ores.mjs';
import {readAtomicRelease} from './atomic-release.mjs';
import {cleanupRealCompilerWorkspace} from './cleanup-real-compiler.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
const compiler=process.env.ATTO_LLVM_COMPILER,digest=process.env.ATTO_LLVM_COMPILER_SHA256;
assert.ok(compiler&&isAbsolute(compiler),'absolute LLVM compiler required');
assert.match(digest??'',/^[a-f0-9]{64}$/);
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=(await readBoundedRegularFile(compiler,256*1024*1024,'invalid LLVM compiler')).bytes;
assert.equal(sha(bytes),digest);
const dir=await mkdtemp(join(tmpdir(),'atto-llvm-fixed-match-'));
const choose='fnc choose(bool flag): int { val int result = match flag over on true -> { val int local = 7; return local; } on false -> { const int local = 9; return local; } end; return result; } ';
const positives=[
 [choose+'pub fnc main(): int { return choose(true); }',7n],
 [choose+'pub fnc main(): int { return choose(false); }',9n],
 ['pub fnc main(): int { val result: int = match true over on false -> 0, on true -> { int local = 40; return local + 2; } end; return result; }',42n]
];
const negatives=[
 ['pub fnc main(): int { val int result = match true over on true -> { let int local = 7; return local; } on false -> 0 end; return result; }','E_MATCH_VALUE'],
 ['pub fnc main(): int { val int result = match true over on true -> { const bool local = true; return local; } on false -> 0 end; return result; }','E_MATCH_VALUE'],
 ['pub fnc main(): int { val int result = match true over on true -> 7 end; return result; }','E_MATCH_VALUE'],
 ['pub fnc main(): int { val int result = match true over on true -> 7, on true -> 8 end; return result; }','E_MATCH_VALUE'],
 ['pub fnc main(): int { val int result = match true over on true -> { const int local = true; return local; } on false -> 0 end; return result; }','E_TYPE']
];
try{
 const pinned=join(dir,'llvm');await writeFile(pinned,bytes,{flag:'wx',mode:0o500});
 const build=(source,output)=>compileOresToWasm({compiler:pinned,compilerSha256:digest,source,output,environment:'browser',publication:'atomic'});
 for(const [i,[text,expected]] of positives.entries()){
  const source=join(dir,'p'+i+'.atto'),output=join(dir,'p'+i+'.wasm');
  await writeFile(source,text,{flag:'wx',mode:0o400});
  const built=await build(source,output);const release=await readAtomicRelease(output);
  assert.equal(built.compilerSha256,digest);assert.equal(built.sourceSha256,sha(Buffer.from(text)));
  assert.equal(built.wasmSha256,sha(release.wasm));
  assert.equal(release.manifest.memory.maximumPages,2);
  const actual=await runIsolatedCoreGuest(release.wasm,{expectedSha256:built.wasmSha256,timeoutMs:10000});
  assert.equal(actual.value,expected);assert.equal(actual.admission.imports,0);
  assert.equal(actual.admission.hostCapabilities,0);
  console.log(JSON.stringify({case:i,wasm_sha256:built.wasmSha256,value:String(actual.value)}));
 }
 for(const [i,[text,diagnostic]] of negatives.entries()){
  const source=join(dir,'n'+i+'.atto'),output=join(dir,'n'+i+'.wasm');
  await writeFile(source,text,{flag:'wx',mode:0o400});
  await assert.rejects(build(source,output),e=>e.status===1&&e.signal===null&&e.stdout===''&&String(e.stderr).includes(diagnostic));
  for(const suffix of ['', '.artifact.json','.provenance.json','.current.json','.releases'])
   await assert.rejects(stat(output+suffix),{code:'ENOENT'});
 }
 console.log('LLVM_FIXED_MATCH_CORE_HOST_PASS positives=3 negatives=5');
}finally{await cleanupRealCompilerWorkspace(dir);}
