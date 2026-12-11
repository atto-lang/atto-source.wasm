// Qualification of the Wasm bridge, using a real pinned LLVM compiler.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const MIN=-(1n<<63n),MAX=(1n<<63n)-1n;
const edges=[MIN,MIN+1n,-3037000500n,-3037000499n,-2n,-1n,0n,1n,2n,3037000499n,3037000500n,MAX-1n,MAX];
const hash=b=>createHash('sha256').update(b).digest('hex');
export const cases=edges.flatMap(a=>edges.map(b=>{
  const p=a*b;
  const source=`fnc multiply(int a,int b):int { return a*b; }\npub fnc main():int { return multiply(${a},${b}); }\n`;
  return {source,expected:p>=MIN&&p<=MAX?p.toString():null,source_sha256:hash(source)};
}));
assert.equal(cases.length,169);
assert.equal(new Set(cases.map(c=>c.source_sha256)).size,169);
assert.equal(cases.filter(c=>c.expected!==null).length,99);
export function verifyGuest(bytes,expected){
  assert.ok(WebAssembly.validate(bytes),'invalid guest');
  const module=new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[],'unexpected host imports');
  const {exports}=new WebAssembly.Instance(module,{});
  assert.equal(typeof exports.main,'function');
  if(expected===null)assert.throws(()=>exports.main(),WebAssembly.RuntimeError);
  else assert.equal(exports.main(),BigInt(expected),'incorrect full-width result');
}
export function verifyReceipt(record,bytes,row,compilerHash){
  assert.equal(record.sourceSha256,row.source_sha256);
  assert.equal(record.compilerSha256,compilerHash);
  assert.equal(record.wasmSha256,hash(bytes));
  assert.equal(record.importCount,0);
  assert.equal(record.exportName,'main');
  assert.equal(record.wasmBytes,bytes.length);
  assert.match(record.llvmIrSha256,/^[0-9a-f]{64}$/);
}
async function main(){
  if(process.argv.length===3&&process.argv[2]==='--inventory'){
    console.log('WASM_DYNAMIC_MUL_INVENTORY cases=169 values=99 overflows=70 compiler=NOT_EXECUTED');return;
  }
  assert.equal(process.argv.length,3,'expected pinned LLVM compiler executable');
  const compiler=resolve(process.argv[2]),before=hash(readFileSync(compiler));
  const {compileOresToWasm}=await import('../scripts/compile-ores.mjs');
  const work=mkdtempSync(join(tmpdir(),'atto-wasm-dynamic-mul-'));
  try{
    const results=[];
    for(const [i,c] of cases.entries()){
      const source=join(work,`${i}.atto`),output=join(work,`${i}.wasm`);
      writeFileSync(source,c.source,{flag:'wx'});
      // Do not count compiler refusal or a generic unrelated trap as overflow.
      const record=await compileOresToWasm({compiler,compilerSha256:before,source,output,
        ...(c.expected===null?{checkedOverflowOperation:'smul'}:{})});
      const bytes=readFileSync(output);
      verifyReceipt(record,bytes,c,before);
      verifyGuest(bytes,c.expected);
      results.push({source_sha256:c.source_sha256,ir_sha256:record.llvmIrSha256,guest_sha256:record.wasmSha256,expected:c.expected});
    }
    assert.equal(hash(readFileSync(compiler)),before,'compiler changed');
    console.log(JSON.stringify({compiler_sha256:before,cases:169,values:99,overflows:70,results}));
    console.log('WASM_DYNAMIC_MUL_PASS cases=169 values=99 overflows=70');
  }finally{rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
