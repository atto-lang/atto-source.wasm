import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {instantiateNominalLocal} from '../src/nominal-enum-local-dispatch-v1.mjs';
const file=process.argv[2];
assert.ok(file,'actual compiler-produced Wasm path required');
const fixture=readFileSync(new URL('./fixtures/nominal-enum-local-v1.atto',import.meta.url));
assert.equal(createHash('sha1').update('blob '+fixture.length+'\0').update(fixture).digest('hex'),'f491f51d4d10f2092437f70ffababcbdc0b399aa');
const module=new WebAssembly.Module(readFileSync(file));
const wire_type='atto.enum.local.v1:Work:Ready=1:Run:int=2';
const route=(actor,buffer,type=wire_type,id=1)=>actor.on_route({actor_id:id,wire_type:type,buffer});
const a=instantiateNominalLocal(module,wire_type),b=instantiateNominalLocal(module,wire_type);
assert.throws(()=>instantiateNominalLocal(module,wire_type.replace('Work','Other')),/E_NOMINAL_MODULE/);
await assert.rejects(route(a,Uint8Array.of(1).buffer),/E_GUEST_NOT_READY/);
assert.deepEqual(await a.on_message(),{value:'0',stdout:'',actors:1});
await assert.rejects(a.on_message(),/E_MAIN_ALREADY_CALLED/);
await assert.rejects(route(b,Uint8Array.of(1).buffer),/E_GUEST_NOT_READY/);
for(let tag=0;tag<256;tag++)for(let len=0;len<=10;len++){
 const frame=new ArrayBuffer(len);if(len)new DataView(frame).setUint8(0,tag);
 if(tag===1&&len===1)assert.equal((await route(a,frame)).stdout,'-7\n');
 else if(tag===2&&len===9)assert.equal((await route(a,frame)).stdout,'0\n');
 else await assert.rejects(route(a,frame),/E_ROUTE_WIRE/);
}
for(const n of [-(1n<<63n),-1n,42n,(1n<<63n)-1n]){
 const frame=new ArrayBuffer(9),view=new DataView(frame);view.setUint8(0,2);view.setBigInt64(1,n,true);
 assert.equal((await route(a,frame)).stdout,String(n)+'\n');
}
await assert.rejects(route(a,new SharedArrayBuffer(1)),/E_ROUTE_WIRE/);
await assert.rejects(route(a,Uint8Array.of(1).buffer,'control'),/E_ROUTE_WIRE/);
await assert.rejects(route(a,Uint8Array.of(1).buffer,wire_type,2),/E_ACTOR_REF/);
assert.equal((await route(a,Uint8Array.of(1).buffer)).stdout,'-7\n');
console.log('WASM_NOMINAL_HOST_PASS|tag_length=2816|actual_compiled_kernel=yes|scheduler=no');
