import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,stat,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from './compile-ores.mjs';
import {readAtomicRelease} from './atomic-release.mjs';
import {cleanupRealCompilerWorkspace} from './cleanup-real-compiler.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';

const compiler=process.env.ATTO_LLVM_COMPILER,digest=process.env.ATTO_LLVM_COMPILER_SHA256;
assert.ok(compiler&&isAbsolute(compiler),'absolute real compiler required');
assert.match(digest??'',/^[a-f0-9]{64}$/);
const sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=(await readBoundedRegularFile(compiler,256*1024*1024,'invalid LLVM compiler')).bytes;
assert.equal(sha(bytes),digest);
const dir=await mkdtemp(join(tmpdir(),'atto-common-core-host-'));
const cases=[
 ['literal','42',42n],
 ['precedence','2 + 3 * 4',14n],
 ['grouping','(2 + 3) * 4',20n],
 ['subtraction','50 - 8',42n]
];
if(process.env.ATTO_I64_BOUNDARY==='1') cases.push(
 ['i64-max','9223372036854775806 + 1',9223372036854775807n],
 ['i64-min','(0 - 9223372036854775807) - 1',-9223372036854775808n],
 ['above-js-safe','9007199254740992 + 1',9007199254740993n],
 ['wide-product','3037000499 * 3037000499',9223372030926249001n]
);
try {
 const pinned=join(dir,'llvm');await writeFile(pinned,bytes,{flag:'wx',mode:0o500});
 const build=(source,output)=>compileOresToWasm({compiler:pinned,compilerSha256:digest,source,output,environment:'browser',publication:'atomic'});
 for(const [name,expr,expected] of cases){
  const text='pub fnc main(): int { return '+expr+'; }\n';
  const source=join(dir,name+' é.atto'),output=join(dir,name+'.wasm');
  await writeFile(source,text,{flag:'wx',mode:0o400});
  const built=await build(source,output),release=await readAtomicRelease(output);
  assert.equal(built.compilerSha256,digest);assert.equal(built.sourceSha256,sha(Buffer.from(text)));
  assert.equal(built.wasmSha256,sha(release.wasm));
  assert.equal(release.manifest.memory.maximumPages,2);
  const actual=await runIsolatedCoreGuest(release.wasm,{expectedSha256:built.wasmSha256,timeoutMs:10000});
  assert.equal(actual.value,expected);assert.equal(actual.admission.imports,0);
  assert.equal(actual.admission.hostCapabilities,0);
  console.log(JSON.stringify({name,source_sha256:built.sourceSha256,artifact_sha256:built.wasmSha256,result:String(actual.value),guest_executed:true}));
 }
 for(const [name,text] of [['missing-return','pub fnc main(): int { return ; }'],['unbound-name','pub fnc main(): int { return unknown_value; }']]){
  const source=join(dir,name+'.atto'),output=join(dir,name+'.wasm');
  await writeFile(source,text,{flag:'wx',mode:0o400});
  await assert.rejects(build(source,output),e=>e.status===1&&e.signal===null&&e.stdout===''&&/^oreslang-llvmc:\s+\S.+/m.test(String(e.stderr)));
  for(const suffix of ['', '.artifact.json','.provenance.json','.current.json','.releases'])
   await assert.rejects(stat(output+suffix),{code:'ENOENT'});
 }
 assert.equal(sha(await readFile(pinned)),digest);
 assert.equal(sha(await readFile(compiler)),digest);
 console.log('COMMON_SCALAR_CORE_HOST_PASS positives='+cases.length+' negatives=2');
} finally {await cleanupRealCompilerWorkspace(dir);}
