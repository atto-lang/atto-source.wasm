import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const compiler=resolve(process.env.ATTO_COMPILER??'');
assert(process.env.ATTO_COMPILER);
const dir=mkdtempSync(join(tmpdir(),'atto-mul-reassoc-'));
const lo=-(1n<<63n),hi=(1n<<63n)-1n;
const fit=v=>v>=lo&&v<=hi;
const tuples=[[hi,2n,0n],[0n,hi,2n],[lo,-1n,-1n],[2n,3n,7n],[hi,1n,2n]];
const lit=v=>'('+String(v)+')';
let returns=0,traps=0,distinct=0;
try {
 const {compileOresToWasm:bridge}=await import('../scripts/compile-ores.mjs');
 const before=createHash('sha256').update(readFileSync(compiler)).digest('hex');
 for(const [a,b,c] of tuples){
  const t=a*b*c,l=fit(a*b)&&fit(t),r=fit(b*c)&&fit(t);
  if(l!==r)distinct++;
  for(const [expr,ok] of [['('+lit(a)+'*'+lit(b)+')*'+lit(c),l],[lit(a)+'*('+lit(b)+'*'+lit(c)+')',r]]){
   const source=join(dir,'guest.atto');
   writeFileSync(source,'// oreslang:checked-i64-v1\n'+'pub fnc main(): int { return '+expr+'; }\n');

    const output=join(dir,'guest.wasm');rmSync(output,{force:true});
    await bridge({compiler,source,output});
    const module=new WebAssembly.Module(readFileSync(output));assert.deepEqual(WebAssembly.Module.imports(module),[]);
    const instance=await WebAssembly.instantiate(module,{});
    if(ok)assert.equal(instance.exports.main(),t,expr);
    else assert.throws(()=>instance.exports.main(),WebAssembly.RuntimeError,expr);
   if(ok)returns++;else traps++;
  }
 }
 assert.equal(createHash('sha256').update(readFileSync(compiler)).digest('hex'),before);
 assert.equal(returns+traps,10);assert.equal(distinct,3);assert.equal(returns,5);assert.equal(traps,5);
 console.log('WASM_MUL_REASSOCIATION_PASS cases=10 returns=5 traps=5 distinct=3');
}finally{rmSync(dir,{recursive:true,force:true});}
