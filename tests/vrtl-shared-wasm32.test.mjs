import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';
import {cleanupRealCompilerWorkspace} from '../scripts/cleanup-real-compiler.mjs';
import {readAtomicRelease} from '../scripts/atomic-release.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
const fixtures=[{"name":"admission","sha":"87cbbdcabc55fb25ffda29c54519769fd7f0a339","entry":"vrtl_fixture"},{"name":"lifecycle","sha":"b2e900250142f1d2b0a05d503427c1da5e1d5aec","entry":"lifecycle_fixture"}];
const sha256=b=>createHash('sha256').update(b).digest('hex');
const gitBlob=b=>createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex');
async function fixture(f){
  const b=await readFile(new URL('./fixtures/vrtl-parity/'+f.name+'.atto',import.meta.url));
  assert.equal(gitBlob(b),f.sha);
  return b;
}
test('shared virtual-device source identity (not guest execution)',async()=>{
  for(const f of fixtures)await fixture(f);
});
// The bridge uses the oreslang-llvmc CMake target, not the distinct Rust atto-llvm CLI.
const required=process.env.ATTO_VRTL_WASM_REQUIRED==='1';
test('exact shared fixtures through LLVM wasm32 bridge and isolated runner',{
  skip:!required&&!process.env.ORESLANG_LLVM_COMPILER,timeout:180000
},async()=>{
  const compiler=process.env.ORESLANG_LLVM_COMPILER;
  const digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
  assert.ok(compiler&&isAbsolute(compiler),'absolute compiler path required');
  assert.match(digest??'',/^[a-f0-9]{64}$/);
  const bytes=(await readBoundedRegularFile(compiler,256*1024*1024,'compiler file')).bytes;
  assert.equal(sha256(bytes),digest);
  const dir=await mkdtemp(join(tmpdir(),'atto-vrtl-wasm-'));
  try{
    const pinned=join(dir,'compiler');
    await writeFile(pinned,bytes,{flag:'wx',mode:0o500});
    for(const f of fixtures){
      const source=join(dir,f.name+'.atto'),output=join(dir,f.name+'.wasm');
      const original=await fixture(f);
      const wrapped=Buffer.concat([original,Buffer.from('\npub fnc main(): int { return '+f.entry+'(); }\n')]);
      await writeFile(source,wrapped,{flag:'wx',mode:0o400});
      const built=await compileOresToWasm({compiler:pinned,compilerSha256:digest,source,output,environment:'browser',publication:'atomic'});
      assert.equal(built.sourceSha256,sha256(wrapped));
      const release=await readAtomicRelease(output);
      assert.equal(sha256(release.wasm),built.wasmSha256);
      assert.deepEqual(release.manifest.imports,[]);
      const result=await runIsolatedCoreGuest(release.wasm,{expectedSha256:built.wasmSha256,timeoutMs:5000});
      assert.equal(result.value,42n);
      console.log('VRTL_WASM32_GUEST '+f.name+' result=42 blob='+f.sha);
    }
  }finally{await cleanupRealCompilerWorkspace(dir);}
  await assert.rejects(lstat(dir),{code:'ENOENT'});
});
