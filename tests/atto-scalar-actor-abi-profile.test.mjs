import test from 'node:test';
import assert from 'node:assert/strict';
import {assertScalarActorAbi, ATTO_SCALAR_ACTOR_ABI, LEGACY_SCALAR_ACTOR_ABI} from '../scripts/actor-scalar-abi.mjs';

const u = n => {const b=[];do {b.push((n&127)|(n>127?128:0));n>>>=7;}while(n);return b;};
const vec = items => [...u(items.length), ...items.flat()];
const section = (id, bytes) => [id,...u(bytes.length),...bytes];
const str = s => {const b=[...new TextEncoder().encode(s)];return [...u(b.length),...b];};
const body = code => [...u(code.length+1),0,...code];
const exp = (name,kind,index) => [...str(name),kind,...u(index)];
function guest({prefix='atto_wasm_actor_',mixed=false,alias=false,wrong=false,checked=false}={}) {
  const names=['init','on_message','teardown'].map(x=>prefix+x);
  if(mixed)names[0]=(prefix==='atto_wasm_actor_'?'oreslang_wasm_actor_':'atto_wasm_actor_')+'init';
  const scalar=wrong?0x7f:0x7e;
  const types=[[0x60,0,0],[0x60,1,scalar,1,scalar]];
  const functions=[0,1,0];
  const exports=[...names.map((n,i)=>exp(n,0,i)),exp('memory',2,0)];
  const bodies=[body([0x42,0,0x24,0,0x0b]),body(wrong?[0x20,0,0x0b]:[0x23,0,0x20,0,0x7c,0x24,0,0x23,0,0x0b]),body([0x42,0,0x24,0,0x0b])];
  if(alias)exports.push(exp('oreslang_wasm_actor_init',0,0));
  if(checked){types.push([0x60,0,1,0x7f]);functions.push(2);exports.push(exp(prefix+'frame_status',0,3));bodies.push(body([0x41,0,0x0b]));}
  return Uint8Array.from([0,97,115,109,1,0,0,0,
    ...section(1,vec(types)),...section(3,vec(functions)),
    ...section(5,[1,1,2,2]),...section(6,[1,0x7e,1,0x42,0,0x0b]),
    ...section(7,vec(exports)),...section(10,vec(bodies))]);
}
function validate(bytes,options) {
  assert.equal(WebAssembly.validate(bytes),true,'fixture must be an actual valid core module');
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
  return assertScalarActorAbi(bytes,options);
}
for(const [profile,prefix] of [[ATTO_SCALAR_ACTOR_ABI,'atto_wasm_actor_'],[LEGACY_SCALAR_ACTOR_ABI,'oreslang_wasm_actor_']]){
  test(profile+' exact profile and isolated stateful execution',()=>{
    const bytes=guest({prefix});
    assert.equal(validate(bytes,{actorAbi:profile}),true);
    const mod=new WebAssembly.Module(bytes);
    const a=new WebAssembly.Instance(mod).exports,b=new WebAssembly.Instance(mod).exports;
    for(const x of [a,b]){assert.equal(x.memory.buffer.byteLength,131072);x[prefix+'init']();}
    assert.equal(a[prefix+'on_message'](4n),4n);
    assert.equal(a[prefix+'on_message'](5n),9n);
    assert.equal(b[prefix+'on_message'](7n),7n);
    a[prefix+'teardown']();
    assert.equal(a[prefix+'on_message'](1n),1n); // guest reset only; host owns retirement fencing
    assert.equal(b[prefix+'on_message'](1n),8n);
  });
  test(profile+' other family rejected',()=>assert.throws(()=>validate(guest({prefix:prefix==='atto_wasm_actor_'?'oreslang_wasm_actor_':'atto_wasm_actor_'}),{actorAbi:profile}),/missing function export/));
  test(profile+' mixed family rejected',()=>assert.throws(()=>validate(guest({prefix,mixed:true}),{actorAbi:profile}),/missing function export/));
  test(profile+' wrong signature rejected',()=>assert.throws(()=>validate(guest({prefix,wrong:true}),{actorAbi:profile}),/incorrect function signature/));
}
test('canonical rejects duplicate legacy alias',()=>assert.throws(()=>validate(guest({alias:true}),{actorAbi:ATTO_SCALAR_ACTOR_ABI}),/exact actor lifecycle/));
test('legacy remains the existing default; no automatic fallback',()=>{
  assert.equal(validate(guest({prefix:'oreslang_wasm_actor_'})),true);
  assert.throws(()=>validate(guest()),/missing function export/);
});
test('unknown profile rejected',()=>assert.throws(()=>validate(guest(),{actorAbi:'unknown'}),/unknown scalar actor ABI/));
test('checked recursion remains separate',()=>{
  assert.equal(validate(guest({prefix:'oreslang_wasm_actor_',checked:true}),{checkedRecursionV1:true}),true);
  assert.throws(()=>validate(guest({checked:true}),{actorAbi:ATTO_SCALAR_ACTOR_ABI,checkedRecursionV1:true}),/separate legacy ABI/);
  assert.throws(()=>validate(guest({checked:true}),{actorAbi:ATTO_SCALAR_ACTOR_ABI}),/exact actor lifecycle/);
});
