import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {compileSourceActorToWasm} from '../scripts/compile-source-actor.mjs';

const source=fileURLToPath(new URL('./fixtures/tenant-vm-counter.atto',import.meta.url));
const compiler=process.env.ATTO_CANONICAL_ACTOR_COMPILER;
const clang=process.env.ATTO_CANONICAL_ACTOR_CLANG;
const pin=process.env.ATTO_CANONICAL_ACTOR_COMPILER_SHA256;
const canonical='atto-wasm-actor-v1';
const legacy='legacy-oreslang-wasm-actor-v0';

test('explicit canonical profile requires compiler pin and rejects incompatible selectors',async()=>{
  const fake='/not-a-compiler';
  await assert.rejects(compileSourceActorToWasm({compiler:fake,source,actorAbi:canonical}),/pinned compiler/);
  await assert.rejects(compileSourceActorToWasm({compiler:fake,source,actorAbi:canonical,checkedRecursionV1:true}),/separate ABI/);
  await assert.rejects(compileSourceActorToWasm({compiler:fake,source,actorAbi:'unknown'}),/unknown scalar actor ABI/);
  await assert.rejects(compileSourceActorToWasm({compiler:fake,source:source.replace(/\.atto$/,'.ores'),expectedCompilerSha256:'0'.repeat(64),actorAbi:canonical}),/canonical actor ABI requires/);
});

test('real compiler: canonical and legacy generated guest lifecycle parity',{skip:!compiler&&process.env.ATTO_REQUIRE_CANONICAL_ACTOR!=='1'},async()=>{
  assert.ok(compiler&&clang&&pin,'required real compiler, clang and immutable binary hash');
  assert.equal(createHash('sha256').update(readFileSync(compiler)).digest('hex'),pin);
  const opts={compiler,source,clang,expectedCompilerSha256:pin};
  const traces=[];
  for(const [profile,prefix] of [[canonical,'atto_wasm_actor_'],[legacy,'oreslang_wasm_actor_']]){
    const a=await compileSourceActorToWasm({...opts,actorAbi:profile});
    const b=await compileSourceActorToWasm({...opts,actorAbi:profile});
    assert.deepEqual(a.wasm,b.wasm);
    assert.equal(a.provenance.actorAbi,profile===canonical?canonical:'pooled-actor-i64-v0');
    const m=new WebAssembly.Module(a.wasm);
    assert.deepEqual(WebAssembly.Module.imports(m),[]);
    assert.deepEqual(WebAssembly.Module.exports(m).map(e=>e.name).sort(),['memory',...['init','on_message','teardown'].map(x=>prefix+x)].sort());
    const x=new WebAssembly.Instance(m).exports,y=new WebAssembly.Instance(m).exports;
    for(const v of [x,y]){assert.equal(v.memory.buffer.byteLength,131072);v[prefix+'init']();}
    assert.throws(()=>x[prefix+'init'](),WebAssembly.RuntimeError);
    const trace=[x[prefix+'on_message'](4n),x[prefix+'on_message'](5n),y[prefix+'on_message'](7n)];
    x[prefix+'teardown']();
    assert.throws(()=>x[prefix+'on_message'](1n),WebAssembly.RuntimeError);
    assert.throws(()=>x[prefix+'teardown'](),WebAssembly.RuntimeError);
    trace.push(y[prefix+'on_message'](1n));
    y[prefix+'teardown']();
    assert.deepEqual(trace,[4n,9n,7n,8n]);
    traces.push(trace);
  }
  assert.deepEqual(traces[0],traces[1]);
});
