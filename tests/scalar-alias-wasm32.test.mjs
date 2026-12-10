import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,readFile,stat,rm,readdir,lstat,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';
import {readAtomicRelease} from '../scripts/atomic-release.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
const compiler=process.env.ORESLANG_LLVM_COMPILER;
const digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
const required=process.env.ATTO_SCALAR_ALIAS_WASM_REQUIRED==='1';

test('pinned LLVM complete scalar aliases publish and execute real Wasm32 guests',{
 skip:!compiler&&!digest&&!required, timeout:180000
},async()=>{
 assert.ok(compiler&&isAbsolute(compiler));
 assert.match(digest||'',/^[a-f0-9]{64}$/);
 assert.equal(process.env.ORESLANG_LLVM_SOURCE_SHA,'2ee106098de6024d35c26893fd24cbc517206cc1');
 assert.equal(process.env.ORESLANG_LLVM_SOURCE_TREE,'2778815031a9e616eb630af0555acdf8b7de28ae');
 assert.equal(sha((await readBoundedRegularFile(compiler,256*1024*1024)).bytes),digest);
 const dir=await mkdtemp(join(tmpdir(),'atto-scalar-alias-wasm-'));
 let positive=0,negative=0;
 try{
  const cases=[];
  for(const kind of ['int','bool']){
   for(const shape of ['direct','chain','reverse']){
    const pre=shape==='direct'?`declare type LocalScalar = ${kind};`:shape==='chain'?`declare type BaseScalar = ${kind}; declare type LocalScalar = BaseScalar;`:`declare type LocalScalar = BaseScalar; declare type BaseScalar = ${kind};`;
    for(const literal of kind==='int'?['42']:['true','false']){
     const body=kind==='int'?'return item;':literal==='true'?'if item then return 42; fi return 0;':'if item then return 0; fi return 42;';
     cases.push([kind+'-'+shape+'-'+literal,pre+' pub fnc main(): int { const item: LocalScalar = '+literal+'; '+body+' }',42n]);
    }
   }
  }
  for(const [id,pre,body] of [
   ['unknown','declare type LocalScalar = Missing;','return 42;'],
   ['cycle','declare type LocalScalar = LocalScalar;','return 42;'],
   ['duplicate','declare type LocalScalar = int; declare type LocalScalar = bool;','return 42;'],
   ['wrong-int','declare type LocalScalar = int;','const item: LocalScalar = true; return 42;'],
   ['wrong-bool','declare type LocalScalar = bool;','const item: LocalScalar = 42; return 42;']
  ])cases.push([id,pre+' pub fnc main(): int { '+body+' }',null]);
  for(const [id,source,want] of cases){
   const input=join(dir,id+'.atto'),output=join(dir,id+'.wasm');
   const b=Buffer.from(source+'\n');
   await writeFile(input,b,{flag:'wx',mode:0o400});
   const build=()=>compileOresToWasm({compiler,compilerSha256:digest,source:input,output,environment:'browser',publication:'atomic'});
   if(want===null){
    await assert.rejects(build,e=>{
     assert.equal(e.status,1);assert.equal(e.signal,null);assert.equal(e.stdout,'');
     assert.match(String(e.stderr),/type|alias|duplicate|cycle|denot|bool|int/i);return true;
    },id);
    for(const suffix of ['', '.artifact.json','.provenance.json','.current.json','.releases'])
     await assert.rejects(stat(output+suffix),{code:'ENOENT'});
    negative++;
   }else{
    const built=await build(),release=await readAtomicRelease(output);
    assert.equal(built.sourceSha256,sha(b));assert.equal(built.compilerSha256,digest);
    assert.equal(built.wasmSha256,sha(release.wasm));
    assert.equal(release.manifest.wasmSha256,built.wasmSha256);
    const result=await runIsolatedCoreGuest(release.wasm,{expectedSha256:built.wasmSha256,timeoutMs:5000});
    assert.equal(result.value,want,id);assert.equal(result.admission.imports,0);assert.equal(result.admission.hostCapabilities,0);
    positive++;
   }
   assert.deepEqual(await readFile(input),b);
   console.log('SCALAR_ALIAS_WASM',id,want===null?'reject':'guest',sha(b));
  }
  assert.equal(positive,9);assert.equal(negative,5);
  console.log('SCALAR_ALIAS_WASM_PASS positive=%d negative=%d',positive,negative);
 }finally{
  for(const name of await readdir(dir)){
   if(!name.endsWith('.wasm.releases'))continue;
   const root=join(dir,name);
   if(!(await lstat(root)).isDirectory())continue;
   for(const entry of await readdir(root)){
    if(!/^[a-f0-9]{64}$/.test(entry))continue;
    const release=join(root,entry);
    if((await lstat(release)).isDirectory())await chmod(release,0o700);
   }
  }
  await rm(dir,{recursive:true,force:true});
 }
});
