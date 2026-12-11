import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileOresToWasm} from '../scripts/compile-ores.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const compiler=process.env.ORESLANG_LLVM_COMPILER, compilerSha256=process.env.ORESLANG_LLVM_COMPILER_SHA256;
assert.ok(compiler&&/^[a-f0-9]{64}$/.test(compilerSha256),'real compiler required');
const dir=await mkdtemp(join(tmpdir(),'vision-wasm-'));
try{
 for(const [name,expected] of [['budget',42n],['overlap',42n],['wrong-oracle',1n]]){
  const source=fileURLToPath(new URL('../fixtures/vision-scalar/'+name+'.atto',import.meta.url)),output=join(dir,name+'.wasm');
  const receipt=await compileOresToWasm({compiler,compilerSha256,source,output,operatorProfile:'canonical-i64-v5'});
  assert.equal(receipt.compilerSha256,compilerSha256);
  assert.equal(receipt.sourceSha256,hash(await readFile(source)));
  const bytes=await readFile(output);assert.equal(receipt.wasmSha256,hash(bytes));
  const module=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const instance=new WebAssembly.Instance(module,{});assert.equal(instance.exports.main(),expected);
  console.log(JSON.stringify({name,source:receipt.sourceSha256,wasm:receipt.wasmSha256,result:String(expected)}));
 }
 console.log('VISION_WASM_BRIDGE_PASS cases=16 wrong_oracle=1');
}finally{await rm(dir,{recursive:true,force:true});}
