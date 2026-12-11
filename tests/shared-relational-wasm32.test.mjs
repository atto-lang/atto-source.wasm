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

const pins={
  "stdlib/core/query_bounds.atto": "63d1c659e49967777fc6ff0240699d4c6fabf578",
  "conformance/relational/query_bounds.atto": "2b65b253e6ab249231bde83584d955d17818a961",
  "stdlib/core/query_truth.atto": "f9259c61f9197140144c6b56bd97613ff06ae1af",
  "conformance/relational/query_truth.atto": "5c740cb9201571ee90139c2a7967cb8ff58208f0",
  "stdlib/core/query_range.atto": "fc7ba6d56993570295563d22d3ba428ed8447146",
  "conformance/relational/query_range.atto": "ce2d82cb1bf6a278bcf83b364215f7705983bb43",
  "stdlib/core/query_key.atto": "9598b3416812fba835632dc1bc9f01e4437d48c1",
  "conformance/relational/query_key.atto": "d46d09c9c6a0a74b3e83282f3c385edf9b11973c",
  "stdlib/core/query_index.atto": "b56cb7b9ec0e2119945c73fcecbcff352635cc52",
  "conformance/relational/query_index.atto": "d3afbd24266f7511578893dbc9382b6e7b61b6f7"
};
const cases=[["query_bounds","query"],["query_truth","truth"],["query_range","ranges"],["query_key","keys"],["query_index","index"]];
const sha256=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update(Buffer.from('blob '+b.length+'\0','ascii')).update(b).digest('hex');
async function load(path){
 const bytes=await readFile(new URL('./fixtures/shared-relational-v1/'+path,import.meta.url));
 assert.equal(blob(bytes),pins[path],'shared blob drift '+path);
 return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
test('ten exact relational source blobs (source only)',async()=>{
 for(const p of Object.keys(pins))await load(p);
});
for(const [name,alias] of cases)test('real isolated wasm32 '+name,{
 skip:process.env.ATTO_RELATIONAL_WASM_REQUIRED!=='1',timeout:180000
},async()=>{
 const compiler=process.env.ORESLANG_LLVM_COMPILER,digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
 assert.ok(compiler&&isAbsolute(compiler));
 assert.match(digest??'',/^[a-f0-9]{64}$/);
 assert.equal(process.env.ORESLANG_LLVM_SOURCE_SHA,'d6294214ce76051de70b9c5381b389df0b72a152');
 assert.equal(process.env.ORESLANG_LLVM_SOURCE_TREE_SHA,'82014c84456d3ddd69e0ff210b7767614e4b0abf');
 const binary=(await readBoundedRegularFile(compiler,256*1024*1024,'compiler')).bytes;
 assert.equal(sha256(binary),digest);
 const dir=await mkdtemp(join(tmpdir(),'atto-rel-wasm-'));
 try{
  const pinned=join(dir,'compiler');
  await writeFile(pinned,binary,{flag:'wx',mode:0o500});
  const corePath='stdlib/core/'+name+'.atto';
  const core=await load(corePath),entry=await load('conformance/relational/'+name+'.atto');
  const header='import module '+alias+' from "'+corePath+'";\n';
  assert.ok(entry.startsWith(header));
  const body=entry.slice(header.length);
  assert.ok(body.includes(alias+'.')&&!body.includes('import'));
  // Explicit test-only flattening; not canonical module linking.
  const bytes=Buffer.from(core+'\n'+body.replaceAll(alias+'.',''));
  const source=join(dir,'guest.atto'),output=join(dir,'guest.wasm');
  await writeFile(source,bytes,{flag:'wx',mode:0o400});
  const built=await compileOresToWasm({compiler:pinned,compilerSha256:digest,source,output,environment:'browser',publication:'atomic'});
  assert.equal(built.sourceSha256,sha256(bytes));
  assert.equal(built.compilerSha256,digest);
  const release=await readAtomicRelease(output);
  assert.equal(sha256(release.wasm),built.wasmSha256);
  assert.deepEqual(release.manifest.imports,[]);
  assert.deepEqual(release.manifest.requiredCapabilities,[]);
  const result=await runIsolatedCoreGuest(release.wasm,{expectedSha256:built.wasmSha256,timeoutMs:5000});
  assert.equal(result.value,0n);
  assert.equal(result.admission.imports,0);
  assert.equal(result.admission.hostCapabilities,0);
  console.log('RELATIONAL_WASM32_PASS '+name+' '+built.wasmSha256);
 }finally{await cleanupRealCompilerWorkspace(dir);}
 await assert.rejects(lstat(dir),{code:'ENOENT'});
});
