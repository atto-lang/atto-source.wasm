// Exact public fixture admission only, not a module graph or replay guest execution.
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
const compiler=await createCompiler(bytes);
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const decoder=new TextDecoder('utf-8',{fatal:true});
function positive(){
  const r=compiler.compile('pub fnc main(): int { return 42; }');
  assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
  const m=new WebAssembly.Module(r.wasm);
  assert.deepEqual(WebAssembly.Module.imports(m),[]);
  const x=new WebAssembly.Instance(m,{}).exports;
  assert.equal(x.main(),42n);
  assert.equal(x.panic_code.value,0);
}
positive();
const cases=[];
for(const [name,blob] of [
 ['native-replay-stream-contract.atto','c38dde38a38d061f31b1455568e9162d5703022b'],
 ['replay_stream.atto','d223d1ac27c0684214173a8d87429f5aae5484ec']]){
  const b=await readFile(new URL('../contracts/replay_stream_v1/'+name,import.meta.url));
  assert.equal(hash(b),blob);
  const source=decoder.decode(b);
  const r=compiler.compile(source),again=compiler.compile(source);
  assert.equal(r.ok,false,'Standalone fixture accepted: inspect module support; no graph execution established');
  assert.equal('wasm' in r,false);
  assert.equal('esm' in r,false);
  assert.deepEqual(again,r);
  assert.ok(r.diagnostics.length>0);
  assert.ok(r.diagnostics.every(d=>typeof d.message==='string'&&d.message.length>0));
  cases.push({name,blob,diagnostics:r.diagnostics});
  positive();
}
console.log(JSON.stringify({status:'PASS',scope:'standalone fixture rejection and same-instance recovery only',
 compiler_sha256:digest,cases,positive_controls:3,artifact_free_rejections:2,
 replay_guest_executed:0,module_graph:'NOT_QUALIFIED'}));
