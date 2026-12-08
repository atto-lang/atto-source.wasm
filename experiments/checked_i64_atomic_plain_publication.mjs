// HOST_ONLY: actual Wasm kernel plus test-only ordinary Wasm payload loads/stores.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker,isMainThread,workerData} from 'node:worker_threads';
const ROUNDS=10000n,MASK=0x9e3779b97f4a7c15n;
async function instance(module,memory){return (await WebAssembly.instantiate(module,{env:{memory}})).exports;}
if(!isMainThread){
  const {module,memories,gate,id,publish,observe}=workerData;
  const [ready,ack]=await Promise.all(memories.map(m=>instance(module,m)));
  for(const e of [ready,ack])e.__stack_pointer.value=196608+65536*id;
  const g=new Int32Array(gate);
  Atomics.add(g,0,1);Atomics.notify(g,0);
  while(Atomics.load(g,1)===0){if(Atomics.wait(g,1,0,10000)==='timed-out')throw Error('startup timeout');}
  function read(e){assert.equal(e.checked_load(observe,id),0);return e.receipt(id);}
  function write(e,v){assert.equal(e.checked_store(v,publish),0);}
  function wait(e,target){const deadline=performance.now()+10000;for(;;){const v=read(e);if(v===target)return;if(v>target||performance.now()>=deadline)throw Error('publication timeout or sequence overshoot');}}
  for(let i=1n;i<=ROUNDS;i++){
    const v=BigInt.asIntN(64,i*MASK);
    if(id===0){wait(ack,i-1n);ready.plain_write(v);write(ready,i);}
    else{wait(ready,i);assert.equal(ready.plain_read(0),v,'stale payload');assert.equal(ready.plain_read(1),~v,'inconsistent payload');write(ack,i);}
  }
}else{
  const module=await WebAssembly.compile(fs.readFileSync(process.argv[2]));
  for(const [publish,observe] of [[2,1],[4,4]]){
    const memories=Array.from({length:2},()=>new WebAssembly.Memory({initial:6,maximum:6,shared:true}));
    const es=await Promise.all(memories.map(m=>instance(module,m)));for(const e of es)e.init(0n);
    const gate=new SharedArrayBuffer(8),g=new Int32Array(gate),workers=[];
    let timer;
    try{
      const done=[0,1].map(id=>{
        const w=new Worker(new URL(import.meta.url),{workerData:{module,memories,gate,id,publish,observe}});workers.push(w);
        return new Promise((resolve,reject)=>{w.once('error',reject);w.once('exit',c=>c===0?resolve():reject(Error('worker exit '+c)));});
      });
      const completion=Promise.all(done);completion.catch(()=>{});
      const deadline=performance.now()+10000;
      while(Atomics.load(g,0)!==2){if(performance.now()>=deadline)throw Error('startup timeout');await new Promise(r=>setTimeout(r,1));}
      Atomics.store(g,1,1);Atomics.notify(g,1);
      await Promise.race([completion,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('worker deadline')),30000);})]);
      assert.equal(es[0].observe(),ROUNDS);assert.equal(es[1].observe(),ROUNDS);
      console.log('PASS store='+publish+' load='+observe+' rounds='+ROUNDS);
    }finally{clearTimeout(timer);await Promise.all(workers.map(w=>w.terminate()));}
  }
}
