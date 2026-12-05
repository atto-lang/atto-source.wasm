import assert from 'node:assert/strict';
import {createContinuationBackingBank} from '../src/continuation-backing-v1.mjs';
const gate=()=>{let open;const promise=new Promise(r=>open=r);return {open,promise};};
for(const mode of ['array-buffer','linear-memory']){
 let cases=0,callbacks=0,borrowPairs=0;
 const bank=createContinuationBackingBank([16,8],2,mode),size=bank.backingBytes();
 for(let n=0;n<128;n++)for(const fail of [false,true]){
  const a=bank.open([16,null]),b=bank.open([null,8]);assert(a&&b);
  const started=gate(),resume=gate(),fault=new Error('fault');let escaped;
  const run=a.tryInvoke(async v=>{escaped=v;v.write(0,0,42);v.write(0,15,91);started.open();await resume.promise;assert.equal(v.read(0,0),42);if(fail)throw fault;v.write(0,15,7);});
  const settled=run.then(x=>({x}),e=>({e}));
  await started.promise;assert.equal(a.tryRead(),null);assert.equal(await a.tryInvoke(()=>{}),false);
  assert(a.stop());assert.equal(a.state(),'draining');assert(!a.stop());assert.equal(a.tryRead(),null);
  assert.deepEqual(bank.snapshot(),[16n,8n]);assert.equal(bank.open([1,null]),null);
  assert(b.stop());assert.equal(b.state(),'retired');assert.deepEqual(bank.snapshot(),[16n,0n]);
  const peer=bank.open([null,8]);assert(peer);assert(peer.stop());
  resume.open();assert.deepEqual(await settled,fail?{e:fault}:{x:true});
  assert.equal(a.state(),'retired');assert.throws(()=>escaped.read(0,0));assert.throws(()=>escaped.write(0,0,1));
  assert.deepEqual(bank.snapshot(),[0n,0n]);callbacks++;
  const c=bank.open([16,8]);assert(c);
  assert(await c.tryInvoke(v=>{for(let p=0;p<2;p++)for(let i=0;i<(p?8:16);i++)assert.equal(v.read(p,i),0);v.write(0,0,23);}));
  const r=c.tryRead(),s=c.tryRead();assert(r&&s);assert.equal(r.read(0,0),23);
  assert.equal(await c.tryInvoke(()=>{}),false);assert(c.stop());assert.equal(c.state(),'draining');
  assert.equal(c.tryRead(),null);assert(r.close());assert(!r.close());assert.throws(()=>r.read(0,0));
  assert.deepEqual(bank.snapshot(),[16n,8n]);assert.equal(s.read(0,0),23);assert(s.close());
  assert.equal(c.state(),'retired');assert.deepEqual(bank.snapshot(),[0n,0n]);assert.equal(bank.backingBytes(),size);borrowPairs++;cases++;
 }
 assert.equal(cases,256);console.log('CONTINUATION_BACKING_PASS mode='+mode+' histories=256 async='+callbacks+' borrow_pairs='+borrowPairs);
}
