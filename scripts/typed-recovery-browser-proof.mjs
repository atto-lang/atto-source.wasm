import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {createCompiler} from '../src/canonical-browser-compiler.mjs';
async function run({bytes,fixture}){
  const compiler=await createCompiler(bytes);
  const compile=s=>compiler.compile(s,'wasm','typed-recovery-v1');
  const source=n=>readFileSync(join(fixture,n+'.atto'),'utf8');
  const rows=readFileSync(join(fixture,'expected.tsv'),'utf8').trimEnd().split('\n');
  assert.equal(rows.shift(),'case\tcategory\tvalue');assert.equal(rows.length,10);
  let values=0,zero=0;
  for(const row of rows){
    const [name,category,value]=row.split('\t');
    const r=compile(source(name));assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
    assert.deepEqual(r.diagnostics,[]);assert.deepEqual(r.wasm,compile(source(name)).wasm);
    const mod=new WebAssembly.Module(r.wasm);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
    const g=new WebAssembly.Instance(mod,{}).exports;
    assert.deepEqual(Object.keys(g).sort(),['main','panic_code']);
    for(let i=0;i<3;i++){
      g.panic_code.value=99;
      if(category==='ok'){assert.equal(g.main(),BigInt(value));assert.equal(g.panic_code.value,0);values++;}
      else{assert.equal(category,'divide-zero');assert.throws(()=>g.main(),WebAssembly.RuntimeError);assert.equal(g.panic_code.value,2);zero++;}
    }
  }
  const invalid=[source('nested'),'pub fnc main():int{throw 42;}',
    'pub fnc main():int{try{return 1/0;}catch(e){if e is type Error{return 73;}else{throw e;}}finally{}}',
    'pub fnc main():int{try{return 1/0;}catch(e){if e is type ArithmeticOverflowError{return 73;}else{throw other;}}finally{}}',
    'pub fnc main():int{try{return 1/0;}catch(e){if e is type ArithmeticOverflowError{return 73;}else{return 99;}}finally{}}'];
  for(const s of invalid){
    const r=compile(s);assert.equal(r.ok,false);assert(!Object.hasOwn(r,'wasm')&&!Object.hasOwn(r,'esm'));
    assert.match(r.diagnostics[0].message,/^E_TYPED_OVERFLOW_V1:/);
    const ordinary=compiler.compile('pub fnc main(): int {return 42;}');
    assert.equal(ordinary.ok,true);assert.equal(new WebAssembly.Instance(new WebAssembly.Module(ordinary.wasm),{}).exports.main(),42n);
  }
  assert.throws(()=>compiler.compile(source('normal'),'javascript','typed-recovery-v1'),/E_TYPED_RECOVERY_UNSUPPORTED/);
  assert.deepEqual([values,zero],[24,6]);
  return 'WASM_BROWSER_RECOVERY_PASS values=24 divide_zero=6 denied=5 ordinary_reuse=5 target_denial=1';
}
if(isMainThread){
  const [path,fixture]=process.argv.slice(2);
  const result=await new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{bytes:readFileSync(path),fixture},resourceLimits:{maxOldGenerationSizeMb:96,stackSizeMb:4}});
    const timer=setTimeout(()=>{void w.terminate();reject(Error('browser proof timeout'));},60000);
    w.once('message',v=>{clearTimeout(timer);void w.terminate();v.ok?resolve(v.value):reject(Error(v.error));});
    w.once('error',e=>{clearTimeout(timer);reject(e);});
    w.once('exit',code=>{clearTimeout(timer);if(code!==0)reject(Error('worker exit '+code));});
  });
  console.log(result);
}else{
  try{parentPort.postMessage({ok:true,value:await run(workerData)});}
  catch(e){parentPort.postMessage({ok:false,error:String(e.stack??e)});}
}
