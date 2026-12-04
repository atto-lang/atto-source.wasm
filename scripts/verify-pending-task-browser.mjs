#!/usr/bin/env node
// Actual generated task ABI execution; no scheduler/language cancellation claim.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const [path,digest]=process.argv.slice(2);
if(process.argv.length!==4||!path||!/^[a-f0-9]{64}$/.test(digest??''))
  throw Error('Usage: node scripts/verify-pending-task-browser.mjs <compiler.wasm> <sha256>');
const bytes=await readFile(path);
assert.ok(bytes.length>8&&bytes.length<=64*1024*1024);
await verifyCompilerBytes(bytes,digest,bytes.length);
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
const c=await createCompiler(bytes);
const source='pub susp fnc main(): int { val n = 40; await sleeper(1ms); return n + 2; }\n';
const compiled=c.compile(source), repeat=c.compile(source);
assert.equal(compiled.ok,true,JSON.stringify(compiled.diagnostics));
assert.equal(repeat.ok,true,JSON.stringify(repeat.diagnostics));
assert.deepEqual(compiled.wasm,repeat.wasm);
const mod=new WebAssembly.Module(compiled.wasm);
assert.deepEqual(WebAssembly.Module.imports(mod),[]);
const sections=WebAssembly.Module.customSections(mod,'atto.task.v1');
assert.equal(sections.length,1);
assert.deepEqual([...new Uint8Array(sections[0])],[1]);
function fresh(){
  const x=new WebAssembly.Instance(mod,{}).exports;
  assert.equal(x.main,undefined);
  assert.ok(x.panic_code instanceof WebAssembly.Global);
  for(const name of ['main','resume','request','result','close'])
    assert.equal(typeof x['atto_task_'+name],'function');
  return x;
}
const offset=h=>BigInt.asUintN(64,h)&0xffffffffn;
const generation=h=>BigInt.asUintN(64,h)>>32n;
function pending(x){
  const h=x.atto_task_main();
  assert.equal(typeof h,'bigint');assert.notEqual(h,0n);
  assert.equal(x.atto_task_resume(h,0n),5,'expected SLEEP, not DONE or host substitute');
  assert.equal(x.atto_task_request(h),1n);
  assert.equal(x.panic_code.value,0);
  return h;
}
function done(x,h){
  assert.equal(x.atto_task_resume(h,0n),0);
  assert.equal(x.atto_task_result(h),42n,'local must survive a real pending/resume boundary');
  x.atto_task_close(h);
  assert.equal(x.panic_code.value,0);
}
function recycled(old,next){
  assert.notEqual(old,next,'generation fence must change handle');
  assert.equal(offset(old),offset(next),'expected LIFO frame recycling');
  assert.equal(generation(next),generation(old)+1n);
}
const x=fresh();
let prior=null, normal=0, pendingClose=0;
for(let i=0;i<128;i++){
  const h=pending(x);
  if(prior!==null)recycled(prior,h);
  if(i%2===0){done(x,h);normal++;}
  else{x.atto_task_close(h);assert.equal(x.panic_code.value,0);pendingClose++;}
  prior=h;
}
assert.equal(normal,64);assert.equal(pendingClose,64);
let stale=0;
for(const reuse of [false,true])for(const op of ['resume','request','result','close']){
  const y=fresh();
  const old=pending(y);y.atto_task_close(old);
  if(reuse){const next=pending(y);recycled(old,next);}
  assert.throws(()=>op==='resume'?y.atto_task_resume(old,0n):y['atto_task_'+op](old),WebAssembly.RuntimeError,op+' stale');
  assert.equal(y.panic_code.value,7,op+' stale panic code');
  stale++;
}
let invalidState=0;
{
  const y=fresh(),h=pending(y);
  assert.throws(()=>y.atto_task_result(h),WebAssembly.RuntimeError);
  assert.equal(y.panic_code.value,7);invalidState++;
}
{
  const y=fresh(),h=pending(y);
  assert.equal(y.atto_task_resume(h,0n),0);
  assert.throws(()=>y.atto_task_resume(h,0n),WebAssembly.RuntimeError);
  assert.equal(y.panic_code.value,7);invalidState++;
}
assert.equal(stale,8);assert.equal(invalidState,2);
// Independent generated-browser-compiler gate. The embedder deliberately
// plants header-like bytes only in payload slots, not genuine headers/links.
let interiorRejects=0, genuineMultiFrame=0;
for(const reuse of [false,true])
  for(const delta of [40,80,496])
    for(const op of ['resume','request','result','close']){
      const y=fresh();
      let first=pending(y);
      const second=pending(y);
      if(reuse){
        const old=first;
        y.atto_task_close(old);
        first=pending(y);
        recycled(old,first);
      }
      assert.equal(y.atto_task_request(first),1n);
      assert.equal(y.atto_task_request(second),1n);
      genuineMultiFrame++;
      const interior=Number(offset(first))+delta;
      const mem=new DataView(y.memory.buffer);
      mem.setInt32(interior+8,op==='result'?3:1,true);
      mem.setUint32(interior+12,Number(generation(first)),true);
      mem.setBigInt64(interior+24,123n,true);
      const forged=(generation(first)<<32n)|BigInt(interior);
      assert.throws(()=>op==='resume'?y.atto_task_resume(forged,0n):y['atto_task_'+op](forged),
        WebAssembly.RuntimeError,op+' aligned interior delta='+delta+' reuse='+reuse);
      assert.equal(y.panic_code.value,7);
      interiorRejects++;
    }
assert.equal(interiorRejects,24);
assert.equal(genuineMultiFrame,24);

console.log(JSON.stringify({status:'PASS',compiler_sha256:digest,
  guest_sha256:createHash('sha256').update(compiled.wasm).digest('hex'),
  source_sha256:createHash('sha256').update(source).digest('hex'),
  normal_resume:normal,pending_close:pendingClose,recycled:127,stale_handle_rejects:stale,invalid_state_rejects:invalidState,
  interior_frame_rejects:interiorRejects,genuine_multi_frame_controls:genuineMultiFrame,
  scope:'actual generated SLEEP/resume/close frame ABI; host-driven wake and close',
  scheduler_cancellation:'NOT_OBSERVED',artifact_approval:'NOT_ESTABLISHED_BY_GATE'}));
