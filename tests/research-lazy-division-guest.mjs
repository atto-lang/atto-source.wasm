// Real LLVM-to-Wasm candidate. Explicitly requires a source-owned compiler pin.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';
import {readAtomicRelease} from '../scripts/atomic-release.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
import {cleanupRealCompilerWorkspace} from '../scripts/cleanup-real-compiler.mjs';
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const hash=b=>createHash('sha256').update(b).digest('hex');
const bytes=await readFile(new URL('./fixtures/research-lazy-division-corpus-v1.json',import.meta.url));
assert.equal(blob(bytes),'327ce5e87e0dfee41702c7595cf422ecccd1ba40');
const corpus=JSON.parse(bytes);
const compiler=process.env.ORESLANG_LLVM_COMPILER,pin=process.env.ORESLANG_LLVM_COMPILER_SHA256;
assert.ok(compiler&&isAbsolute(compiler));assert.match(pin??'',/^[a-f0-9]{64}$/);
for(const k of ['ORESLANG_LLVM_SOURCE_SHA','ORESLANG_LLVM_SOURCE_TREE_SHA'])assert.match(process.env[k]??'',/^[a-f0-9]{40}$/);
assert.equal(hash((await readBoundedRegularFile(compiler,256*1024*1024,'compiler required')).bytes),pin);
const wrapper='pub fnc main(): int { return 0; }';assert.equal(corpus.source.split(wrapper).length,2);
const lit=n=>n==='-9223372036854775808'?'(-9223372036854775807 - 1)':'('+n+')';
const dir=await mkdtemp(join(tmpdir(),'atto-lazy-wasm-'));
let values=0,traps=0;
try{
 for(const [i,c] of corpus.cases.entries()){
  const src=join(dir,i+'.atto'),output=join(dir,i+'.wasm');
  const body=corpus.source.replace(wrapper,'pub fnc main(): int { return choose('+[c.flag,c.a,c.b].map(lit).join(',')+'); }');
  await writeFile(src,body,{flag:'wx',mode:0o400});
  const build=await compileOresToWasm({compiler,compilerSha256:pin,source:src,output,environment:'browser',publication:'atomic'});
  assert.equal(build.sourceSha256,hash(body));assert.equal(build.compilerSha256,pin);
  const release=await readAtomicRelease(output);
  assert.equal(hash(release.wasm),build.wasmSha256);assert.deepEqual(release.manifest.imports,[]);assert.deepEqual(release.manifest.requiredCapabilities,[]);
  const run=()=>runIsolatedCoreGuest(release.wasm,{expectedSha256:build.wasmSha256,timeoutMs:5000});
  if(c.fault){await assert.rejects(run,e=>/guest rejected or failed:/i.test(String(e?.message))&&/unreachable|integer overflow|arithmetic overflow|divide by zero|division by zero/i.test(String(e?.message)));traps++;}
  else{const actual=await run();assert.equal(actual.value,BigInt(c.expected));assert.equal(actual.admission.imports,0);assert.equal(actual.admission.hostCapabilities,0);values++;}
 }
 assert.equal(values,65);assert.equal(traps,7);
 console.log('LLVM_TO_WASM_ADAPTED_GUEST values=65 traps=7; typed fault identity not certified; compiler provenance requires external source-owned receipt');
}finally{await cleanupRealCompilerWorkspace(dir);}
