// Actual delegated Rust browser compiler, not an independent compiler implementation.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const [path,digest]=process.argv.slice(2);
assert.equal(process.argv.length,4);assert.match(digest,/^[a-f0-9]{64}$/);
const compilerBytes=await readFile(path);await verifyCompilerBytes(compilerBytes,digest,compilerBytes.length);
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(compilerBytes)),[]);
const c=await createCompiler(compilerBytes);
const source="pub susp fnc main(): int {\n        val captured = 11;\n        defer (|int x| -> _ -> { stdio.println(x); })(captured);\n        await sleeper(1ms);\n        defer (|int x| -> _ -> { stdio.println(x); })(22);\n        await sleeper(2ms);\n        return 42;\n    }";
const compiled=c.compile(source),repeat=c.compile(source);
assert.equal(compiled.ok,true,JSON.stringify(compiled.diagnostics));assert.equal(repeat.ok,true);assert.deepEqual(compiled.wasm,repeat.wasm);


const mod=new WebAssembly.Module(compiled.wasm);
const ptr=h=>Number(h&0xffffffffn);
const bytes=(x,h)=>new Uint8Array(x.memory.buffer,ptr(h),552).slice();
const make=log=>new WebAssembly.Instance(mod,{atto:{print_i64:v=>log.push(Number(v)),print_newline:()=>{}}}).exports;
function* interleave(left,prefix=[]){
  if(left.every(n=>n===0)){yield prefix;return;}
  for(let i=0;i<left.length;i++)if(left[i]){
    const next=left.slice();next[i]--;yield* interleave(next,[...prefix,i]);
  }
}
let histories=0,operations=0,reuses=0,stale=0;
for(let a=0;a<=3;a++)for(let b=0;b<=3;b++)for(let c=0;c<=3;c++){
  const target=[a,b,c];if(a+b+c+3>9)continue;
  for(const schedule of interleave(target.map(n=>n+1))){
    const log=[],expected=[],x=make(log);
    const h=target.map(()=>x.atto_task_main()),stage=[0,0,0],closed=[false,false,false];
    for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)assert(Math.abs(ptr(h[i])-ptr(h[j]))>=552);
    for(const i of schedule){
      const peers=h.map((v,j)=>j===i?null:bytes(x,v));
      assert(!closed[i]);
      if(stage[i]===target[i]){
        x.atto_task_close(h[i]);
        if(stage[i]===1)expected.push(11);
        if(stage[i]===2)expected.push(22,11);
        closed[i]=true;
        const own=bytes(x,h[i]);assert(own.slice(16,32).every(v=>v===0));assert(own.slice(40).every(v=>v===0));
        // Immediately recycle, even if peers still have live cleanup captures.
        const recycled=x.atto_task_main();
        assert.equal(ptr(recycled),ptr(h[i]));assert.notEqual(recycled,h[i]);
        assert(bytes(x,recycled).slice(40).every(v=>v===0));
        x.atto_task_close(recycled);reuses++;
      }else{
        const status=x.atto_task_resume(h[i],0n);stage[i]++;
        if(stage[i]===3){assert.equal(status,0);assert.equal(x.atto_task_result(h[i]),42n);expected.push(22,11);}
        else {assert.equal(status,5);assert.equal(x.atto_task_request(h[i]),BigInt(stage[i]));}
      }
      assert.deepEqual(log,expected,'cleanup order or count');
      for(let j=0;j<3;j++)if(j!==i)assert.deepEqual(bytes(x,h[j]),peers[j],'peer changed');
      assert.equal(x.panic_code.value,0);operations++;
    }
    assert(closed.every(Boolean));histories++;
  }
}
// Stale operation controls isolate panic_code in fresh instances and verify
// both live successor and independent peer are byte-for-byte unaffected.
for(const op of ['atto_task_request','atto_task_resume','atto_task_result','atto_task_close']){
  for(const depth of [0,1,2,3]){
    const log=[],x=make(log),old=x.atto_task_main(),peer=x.atto_task_main();
    assert.equal(x.atto_task_resume(peer,0n),5);
    for(let i=0;i<depth;i++)x.atto_task_resume(old,0n);
    x.atto_task_close(old);
    const live=x.atto_task_main();assert.equal(ptr(live),ptr(old));assert.notEqual(live,old);
    assert.equal(x.atto_task_resume(live,0n),5);
    const before=log.slice(),a=bytes(x,live),b=bytes(x,peer);
    assert.throws(()=>op==='atto_task_resume'?x[op](old,0n):x[op](old),WebAssembly.RuntimeError);
    assert.equal(x.panic_code.value,7);
    assert.deepEqual(bytes(x,live),a);assert.deepEqual(bytes(x,peer),b);assert.deepEqual(log,before);
    stale++;
  }
}
assert.equal(histories,18162);assert.equal(operations,153042);assert.equal(reuses,18162*3);assert.equal(stale,16);
console.log('BROWSER_COMPILER_THREE_FRAME_CLEANUP_PASS histories='+histories+' operations='+operations+' reuses='+reuses+' stale='+stale);

console.log('DELEGATED_COMPILER_SHA256='+digest+' GUEST_SHA256='+createHash('sha256').update(compiled.wasm).digest('hex'));
