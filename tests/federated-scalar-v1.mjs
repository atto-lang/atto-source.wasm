import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileOresToWasm} from '../scripts/compile-ores.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const compiler=process.env.ORESLANG_LLVM_COMPILER, compilerSha256=process.env.ORESLANG_LLVM_COMPILER_SHA256;
assert.ok(compiler);assert.match(compilerSha256??'',/^[0-9a-f]{64}$/);
const cases=[['1 * 4 + 3 * -4 + 2 * 2',-4n],['2 * 2 + 1 * 4 + 3 * -4',-4n],['16 * 32767 + 16 * 32767 + 16 * 32767',1572816n],['16 * -32767 + 16 * -32767 + 16 * -32767',-1572816n],['1 + 3 + 2',6n]];
let count=0;
for(const [expression,expected] of cases){
 const work=await mkdtemp(join(tmpdir(),'fed-wasm-'));
 try{
  const source=join(work,'main.atto'),output=join(work,'main.wasm');
  const bytes=Buffer.from('pub fnc main(): int { return '+expression+'; }\n');
  await writeFile(source,bytes,{flag:'wx',mode:0o400});
  const receipt=await compileOresToWasm({compiler,compilerSha256,source,output,operatorProfile:'canonical-i64-v5'});
  assert.equal(receipt.compilerSha256,compilerSha256);
  assert.equal(receipt.sourceSha256,hash(bytes));
  const wasm=await readFile(output);assert.equal(receipt.wasmSha256,hash(wasm));
  const {instance}=await WebAssembly.instantiate(wasm,{});
  assert.equal(instance.exports.main(),expected);count++;
 }finally{await rm(work,{recursive:true,force:true});}
}
assert.equal(count,5);console.log('FEDERATED_SCALAR_WASM_EXECUTED='+count);
