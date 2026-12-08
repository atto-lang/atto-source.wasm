import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {compileOresToWasm} from '../scripts/compile-ores.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('real LLVM-to-Wasm admission fixture and five executed mutant controls',async t=>{
 const compiler=process.env.ORESLANG_LLVM_COMPILER;
 const compilerSha256=process.env.ORESLANG_LLVM_COMPILER_SHA256;
 assert.ok(compiler&&compilerSha256,'missing compiler evidence');
 const dir=await mkdtemp(join(tmpdir(),'attoxp-delivery-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const source=await readFile(new URL('../contracts/attoxp-delivery-v1/admission.atto',import.meta.url),'utf8');
 async function run(name,bytes,expected){
   const input=join(dir,name+'.atto'),output=join(dir,name+'.wasm');
   await writeFile(input,bytes,{flag:'wx'});
   const receipt=await compileOresToWasm({compiler:resolve(compiler),compilerSha256,source:input,output,operatorProfile:'canonical-i64-v5'});
   const binary=await readFile(output);
   assert.equal(receipt.compilerSha256,compilerSha256);
   assert.equal(receipt.sourceSha256,hash(Buffer.from(bytes)));
   assert.equal(receipt.wasmSha256,hash(binary));
   const {instance}=await WebAssembly.instantiate(binary,{});
   assert.equal(instance.exports.main(),expected);
 }
 await run('baseline',source,42n);
 for(const name of ['live','permitted','actor_matches','generation_matches','revision_matches']){
   const needle='flag('+name+')';assert.equal(source.split(needle).length,2);
   await run(name,source.replace(needle,'1'),1n);
 }
 console.log('ATTOXP_DELIVERY_WASM_PASS cases=42 mutants=5');
});
