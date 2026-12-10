// Real compiler-produced wasm32 through the production atomic publication
// bridge and isolated core guest runner. No fallback, skip, or host oracle.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';
import {readAtomicRelease} from '../scripts/atomic-release.mjs';
import {cleanupRealCompilerWorkspace} from '../scripts/cleanup-real-compiler.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
const sha256=b=>createHash('sha256').update(b).digest('hex');
const bytes=await readFile(new URL('./fixtures/hardware-mailbox-predicate-v1.json',import.meta.url));
assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'97b232054b6c68675c1fe49a293754ff46f0a0b5');
const corpus=JSON.parse(bytes);
const compiler=process.env.ORESLANG_LLVM_COMPILER,digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
assert.ok(compiler&&isAbsolute(compiler));assert.match(digest||'',/^[a-f0-9]{64}$/);
const compilerBytes=(await readBoundedRegularFile(compiler,256*1024*1024,'invalid compiler')).bytes;
assert.equal(sha256(compilerBytes),digest);
const dir=await mkdtemp(join(tmpdir(),'atto-mailbox-host-'));
try {
 const pinned=join(dir,'compiler');
 await writeFile(pinned,compilerBytes,{flag:'wx',mode:0o500});
 const params=corpus.inputs.map(k=>'int '+k).join(',');
 const helpers=Object.entries(corpus.formulas).map(([name,expr])=>'fnc pred_'+name+'('+params+'):int { return '+expr+'; }').join('\n');
 const cases=corpus.rows.flatMap(row=>Object.keys(corpus.formulas).map(name=>({call:'pred_'+name+'('+corpus.inputs.map(k=>row.inputs[k]).join(',')+')',expected:row.expected[name]})));
 assert.equal(cases.length,96);
 async function batch(rows,id,mutant=false){
  const source=join(dir,'guest'+id+'.atto'),output=join(dir,'guest'+id+'.wasm');
  const text=helpers+'\npub fnc main():int {\n'+rows.map(({call,expected},i)=>'if '+call+' neq '+(mutant&&i===0?expected^1:expected)+' then return '+(i+1)+'; fi').join('\n')+'\nreturn 42; }';
  await writeFile(source,text,{flag:'wx',mode:0o400});
  const built=await compileOresToWasm({compiler:pinned,compilerSha256:digest,source,output,environment:'browser',publication:'atomic',operatorProfile:'canonical-i64-v5'});
  const release=await readAtomicRelease(output);
  assert.equal(built.compilerSha256,digest);
  assert.equal(built.sourceSha256,sha256(Buffer.from(text)));
  assert.equal(built.wasmSha256,sha256(release.wasm));
  assert.equal(release.manifest.wasmSha256,built.wasmSha256);
  assert.deepEqual(release.manifest.imports,[]);
  assert.deepEqual(release.manifest.requiredCapabilities,[]);
  const result=await runIsolatedCoreGuest(release.wasm,{expectedSha256:built.wasmSha256,timeoutMs:5000});
  assert.equal(result.value,mutant?1n:42n);
  assert.equal(result.admission.imports,0);
  assert.equal(result.admission.hostCapabilities,0);
 }
 for(let i=0;i<cases.length;i+=12)await batch(cases.slice(i,i+12),i);
 await batch(cases.slice(0,12),'negative-oracle',true);
 assert.equal(sha256((await readBoundedRegularFile(pinned,256*1024*1024,'compiler changed')).bytes),digest);
 console.log('HARDWARE_MAILBOX_WASM_HOST_PASS cases=96 batches=8 mutant=1 compiler_sha256='+digest);
}finally{await cleanupRealCompilerWorkspace(dir);}
