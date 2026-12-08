#!/usr/bin/env node
// Bounded experimental guest observation, not a heap-allocation or GC proof.
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const [path,digest]=process.argv.slice(2);
assert.equal(process.argv.length,4);
assert.match(digest??'',/^[a-f0-9]{64}$/);
const info=await stat(path);
assert.ok(info.isFile()&&info.size>8&&info.size<=64*1024*1024);
const bytes=await readFile(path);
await verifyCompilerBytes(bytes,digest,info.size);
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
const c=await createCompiler(bytes);
const source='pub susp fnc main(): int { val n = 40; await sleeper(1ms); return n + 2; }\n';
const result=c.compile(source), repeated=c.compile(source);
assert.equal(result.ok,true,JSON.stringify(result.diagnostics));
assert.equal(repeated.ok,true,JSON.stringify(repeated.diagnostics));
assert.deepEqual(result.wasm,repeated.wasm);
const module=new WebAssembly.Module(result.wasm);
assert.deepEqual(WebAssembly.Module.imports(module),[]);
const sections=WebAssembly.Module.customSections(module,'atto.task.v1');
assert.equal(sections.length,1);
assert.deepEqual([...new Uint8Array(sections[0])],[1]);
const x=new WebAssembly.Instance(module,{}).exports;
assert.ok(x.memory instanceof WebAssembly.Memory);
assert.ok(x.panic_code instanceof WebAssembly.Global);
const offset=h=>BigInt.asUintN(64,h)&0xffffffffn;
const generation=h=>BigInt.asUintN(64,h)>>32n;
const pages=()=>{const n=x.memory.buffer.byteLength;assert.equal(n%65536,0);return n/65536;};
const last=new Map();
let reuse=0,resumes=0,closes=0;
function begin(){
  const h=x.atto_task_main();
  assert.equal(typeof h,'bigint');assert.notEqual(h,0n);
  const off=offset(h),gen=generation(h);
  if(last.has(off)){assert.equal(gen,last.get(off)+1n);reuse++;}
  last.set(off,gen);
  assert.equal(x.atto_task_resume(h,0n),5);
  assert.equal(x.atto_task_request(h),1n);
  assert.equal(x.panic_code.value,0);
  return h;
}
function finish(h,resume){
  if(resume){assert.equal(x.atto_task_resume(h,0n),0);assert.equal(x.atto_task_result(h),42n);resumes++;}
  else closes++;
  x.atto_task_close(h);
  assert.equal(x.panic_code.value,0);
}
const initial=pages();
const a=begin(),b=begin();
assert.notEqual(offset(a),offset(b));
finish(b,true);finish(a,false);
const warm=pages(), warmSlots=last.size;
assert.equal(warmSlots,2);
const samples=4096;
let peak=warm;
for(let i=0;i<samples;i++){
  const first=begin(),second=begin();
  assert.notEqual(offset(first),offset(second));
  peak=Math.max(peak,pages());
  finish(second,i%2===0);finish(first,i%2!==0);
  peak=Math.max(peak,pages());
  assert.equal(pages(),warm,'linear memory grew after bounded warm-up');
  assert.equal(last.size,warmSlots,'new frame offset after bounded warm-up');
}
assert.equal(reuse,samples*2);
assert.equal(resumes,samples+1);
assert.equal(closes,samples+1);
assert.equal(peak,warm);
console.log(JSON.stringify({status:'PASS',compiler_sha256:digest,
  guest_sha256:createHash('sha256').update(result.wasm).digest('hex'),
  initial_pages:initial,warm_pages:warm,peak_pages:peak,final_pages:pages(),
  two_frame_cycles:samples,frame_reuses:reuse,distinct_frame_offsets:last.size,
  normal_resumes:resumes,pending_closes:closes,
  scope:'observed generated guest linear-memory capacity and frame-slot reuse',
  host_heap:'NOT_OBSERVED',physical_release:'NOT_OBSERVED',gc:'NOT_OBSERVED',
  artifact_approval:'NOT_ESTABLISHED_BY_GATE'}));
