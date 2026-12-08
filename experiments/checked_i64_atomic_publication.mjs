// Three independent real shared Wasm atomic kernels. SC-strengthened orders.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
const rounds=4096;
async function instance(module,memory){return (await WebAssembly.instantiate(module,{env:{memory}})).exports;}
if(!isMainThread){
 const {module,memories,publish,observe,id}=workerData;
 const [data,ready,ack]=await Promise.all(memories.map(m=>instance(module,m)));
 for(const e of [data,ready,ack])e.__stack_pointer.value=196608+65536*id;
 const deadline=performance.now()+15000;
 function read(e,o){assert.equal(e.checked_load(o,id),0);return e.receipt(id);}
 function write(e,v,o){assert.equal(e.checked_store(v,o),0);}
 function wait(e,target){for(;;){const n=read(e,observe);assert(n<=target);if(n===target)return;if(performance.now()>deadline)throw Error('deadline');}}
 for(let i=1n;i<=BigInt(rounds);i++){
  if(id===0){wait(ack,i-1n);write(data,-17n*i,0);write(ready,i,publish);}
  else{wait(ready,i);assert.equal(read(data,0),-17n*i);write(ack,i,publish);}
 }
 parentPort.postMessage('done');
}else{
 const module=await WebAssembly.compile(fs.readFileSync(process.argv[2]));
 for(const [publish,observe,label] of [[2,1,'release_acquire'],[4,4,'seq_cst']]){
  const memories=Array.from({length:3},()=>new WebAssembly.Memory({initial:6,maximum:6,shared:true}));
  const es=await Promise.all(memories.map(m=>instance(module,m)));for(const e of es)e.init(0n);
  const ws=[0,1].map(id=>new Worker(new URL(import.meta.url),{workerData:{module,memories,publish,observe,id}}));
  try{
   await Promise.all(ws.map(w=>new Promise((resolve,reject)=>{let done=false;w.on('message',m=>{done=m==='done'});w.once('error',reject);w.once('exit',c=>c===0&&done?resolve():reject(Error('worker exit '+c)));})));
   assert.equal(es[2].observe(),BigInt(rounds));
   console.log('WASM_PUBLICATION_PASS mode='+label+' rounds='+rounds);
  }finally{await Promise.all(ws.map(w=>w.terminate()));}
 }
}
