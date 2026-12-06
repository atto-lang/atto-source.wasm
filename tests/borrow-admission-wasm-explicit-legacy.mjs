// Backend-specific exact-byte execution of the shared explicit legacy corpus.
// This is not a borrow-default-v1 profile gate or an inferred-loan proof.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile,mkdir,readdir,lstat} from 'node:fs/promises';
import {rejectedOutputClean} from './borrow-admission-output-v1.mjs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';
import {readAtomicRelease} from '../scripts/atomic-release.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
import {cleanupRealCompilerWorkspace} from '../scripts/cleanup-real-compiler.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const corpus=await readFile(new URL('./borrow-admission-executable-v1.mjs',import.meta.url));
assert.equal(gitBlob(corpus),'d3dff47c7238574d7f6822aed25405337b75cf19');
// These are the three shared explicit-legacy strings. The independent
// runner uses the actual bridge and verifies publication directly;
// no inferred-profile or self-test output can satisfy this receipt.
const cell='define class ParityCell as\n  pub let int value = 0;\nend\n';
const writer=formal=>'fnc change('+formal+'): void {\n  cell.value = 42;\n  return;\n}\n';
const main=body=>'pub fnc main(): int {\n  let mut ParityCell cell = new ParityCell();\n  '+body+'\n}\n';
const cases=[
 ['explicit-readonly-write',cell+writer('borrow ParityCell cell')+main('change(rt borrow cell); return cell.value;'),false],
 ['explicit-exclusive-write',cell+writer('borrow mut ParityCell cell')+main('change(rt borrow mut cell); return cell.value;'),true],
 ['read-loan-retains-owner',cell+'fnc inspect(borrow ParityCell cell): int { return cell.value; }\n'+main('cell.value = 21; val first: int = inspect(rt borrow cell); return first + cell.value;'),true]
];
const compiler=process.env.ORESLANG_LLVM_COMPILER,digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
assert.ok(compiler&&isAbsolute(compiler),'absolute compiler required');
assert.match(digest??'',/^[a-f0-9]{64}$/);
for(const key of ['ORESLANG_LLVM_SOURCE_SHA','ORESLANG_LLVM_SOURCE_TREE_SHA'])
  assert.match(process.env[key]??'',/^[a-f0-9]{40}$/);
assert.equal(sha((await readBoundedRegularFile(compiler,256*1024*1024)).bytes),digest);
const root=await mkdtemp(join(tmpdir(),'atto-borrow-legacy-wasm-'));
let values=0,rejections=0;
try{
 for(const [id,code,accept] of cases){
  const dir=join(root,id);
  // Each case has its own empty directory so rejection cannot inherit output.
  await mkdir(dir);
  const source=join(dir,'source.ores'),output=join(dir,'guest.wasm');
  await writeFile(source,code,{flag:'wx',mode:0o400});
  const originalDirectory=await lstat(dir);
  const build=()=>compileOresToWasm({compiler,compilerSha256:digest,source,output,environment:'browser',publication:'atomic'});
  if(!accept){
   await assert.rejects(build,e=>e.status===1&&e.signal===null&&e.stdout===''&&
     /^oreslang-llvmc: ownership violation: cannot mutate through shared class borrow(?: at byte [0-9]+)?(?: \[file: source\.ores\])?\s*$/.test(String(e.stderr)));
   assert.deepEqual(await readdir(dir),['source.ores'],'rejected source left artifacts');
   assert.equal(rejectedOutputClean(dir,source,code,originalDirectory),true,'rejection changed source or output directory');
   rejections++;
  }else{
   const receipt=await build(),release=await readAtomicRelease(output);
   assert.equal(receipt.compilerSha256,digest);
   assert.equal(receipt.sourceSha256,sha(code));
   assert.equal(receipt.wasmSha256,sha(release.wasm));
   assert.equal(release.manifest.producer.sourceSha256,sha(code));
   assert.equal(release.manifest.producer.compilerSha256,digest);
   assert.deepEqual(release.manifest.imports,[]);
   assert.deepEqual(release.manifest.requiredCapabilities,[]);
   const result=await runIsolatedCoreGuest(release.wasm,{expectedSha256:receipt.wasmSha256,timeoutMs:5000});
   assert.equal(result.value,42n);
   assert.equal(result.admission.sha256,receipt.wasmSha256);
   values++;
  }
  assert.equal(sha(await readFile(source)),sha(code));
  console.log(JSON.stringify({id,source_sha256:sha(code),scope:'explicit-legacy',result:accept?'executed-42':'semantic-rejection'}));
 }
 assert.equal(values,2);assert.equal(rejections,1);
 console.log('WASM_EXPLICIT_LEGACY_BORROW_PASS values=2 rejections=1');
}finally{await cleanupRealCompilerWorkspace(root);}
