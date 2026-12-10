// HOST_ONLY: bounded histories, not Atto guest or weak-memory refinement.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
const MIN=-(1n<<63n),MAX=(1n<<63n)-1n,N=3,ROUNDS=96;
const MODE=process.argv[2];
const allowed=(q)=>q.op==='load'?[0,1,4].includes(q.o):q.op==='store'?[0,2,4].includes(q.o):q.op==='cas'?q.o>=0&&q.o<=4&&([1,3,1,3,19][q.o]&(1<<q.f))!==0&&q.f>=0&&q.f<=4:q.o>=0&&q.o<=4;
function step(x,q){
 if(!allowed(q))return ['invalid',null,x];
 if(q.op==='load')return ['ok',x,x];
 if(q.op==='store')return ['ok',null,q.a];
 if(q.op==='cas')return [x===q.a?'ok':'mismatch',x,x===q.a?q.b:x];
 const y=q.op==='add'?x+q.a:q.op==='sub'?x-q.a:q.op==='and'?x&q.a:q.op==='or'?x|q.a:q.op==='xor'?x^q.a:q.a;
 return y<MIN||y>MAX?['overflow',null,x]:['ok',x,y];
}
function check(initial,final,history){
 assert(history.length<=20);
 const seen=new Set();
 for(const h of history){assert(Number.isInteger(h.start)&&Number.isInteger(h.end)&&h.start<h.end&&!seen.has(h.start)&&!seen.has(h.end));seen.add(h.start);seen.add(h.end);}
 const pred=history.map(h=>history.reduce((m,p,i)=>p.end<h.start?m|(1<<i):m,0));
 const all=(1<<history.length)-1,dead=new Set();let explored=0;
 function search(mask,x){
   explored++;if(mask===all)return x===final?[]:null;
   const key=mask+':'+x;if(dead.has(key))return null;
   for(let i=0;i<history.length;i++){const h=history[i],b=1<<i;if((mask&b)||(pred[i]&~mask))continue;
     const [status,prior,next]=step(x,h.q);if(status!==h.status||prior!==h.prior)continue;
     const tail=search(mask|b,next);if(tail!==null)return [i,...tail];
   }dead.add(key);return null;
 }
 return {witness:search(0,initial),explored};
}
async function adapter({mode,module,memory,buffer,id}){
 if(mode==='wasm'){
   const e=(await WebAssembly.instantiate(module,{env:{memory}})).exports;
   if(id>=0)e.__stack_pointer.value=196608+65536*id;
   else assert(e.__stack_pointer.value<=131072);
   return {reset:x=>e.init(x),read:()=>e.observe(),run:q=>{
     const old=e.receipt(id);
     const r=q.op==='load'?e.checked_load(q.o,id):q.op==='store'?e.checked_store(q.a,q.o):q.op==='cas'?e.checked_cas(q.a,q.b,q.o,q.f,id):e.checked_rmw(['add','sub','and','or','xor','swap'].indexOf(q.op),q.a,q.o,id);
     if(r===1||r===2||q.op==='store')assert.equal(e.receipt(id),old);
     assert(r>=0&&r<=3);return {status:['ok','overflow','invalid','mismatch'][r],prior:r===0&&q.op!=='store'||r===3?e.receipt(id):null};
   }};
 }
 const {CheckedAtomicI64Cell}=await import('./checked-atomic-i64-cell-v1.mjs');const c=new CheckedAtomicI64Cell(buffer);
 return {reset:x=>c.store(x),read:()=>c.load(),run:q=>{
   try{if(q.op==='store'){c.store(q.a,q.o);return {status:'ok',prior:null};}
   if(q.op==='cas'){const r=c.compare_exchange(q.a,q.b,q.o,q.f);return {status:r.exchanged?'ok':'mismatch',prior:r.observed};}
   const prior=q.op==='load'?c.load(q.o):q.op==='swap'?c.swap(q.a,q.o):c['fetch_'+q.op](q.a,q.o);return {status:'ok',prior};}
   catch(e){if(!(e instanceof RangeError))throw e;const status=e.message==='invalid memory order'?'invalid':e.message==='expected signed i64'?'overflow':null;if(!status)throw e;return {status,prior:null};}
 }};
}
if(!isMainThread){
 const a=await adapter(workerData),g=new Int32Array(workerData.gate);
 parentPort.on('message',({round,qs})=>{
   Atomics.add(g,1,1);Atomics.notify(g,1);while(Atomics.load(g,2)!==round+1)Atomics.wait(g,2,round);
   const history=[];for(const q of qs){const start=Atomics.add(g,0,1);const result=a.run(q);const end=Atomics.add(g,0,1);history.push({q,start,end,...result});}parentPort.postMessage(history);
 });parentPort.postMessage('ready');
}else{
 const make=(op,a=0n,b=0n,o=4,f=4)=>({op,a,b,o,f});
 // Handwritten controls: actual real-time precedence must not be ignored.
 const h=(q,start,end,status,prior)=>({q,start,end,status,prior});
 assert(check(0n,2n,[h(make('add',1n),0,3,'ok',1n),h(make('add',1n),1,2,'ok',0n)]).witness);
 assert.equal(check(0n,2n,[h(make('add',1n),0,1,'ok',1n),h(make('add',1n),2,3,'ok',0n)]).witness,null);
 assert.equal(check(0n,1n,[h(make('add',1n),0,3,'ok',0n),h(make('add',1n),1,2,'ok',0n)]).witness,null);
 assert.equal(check(MAX,MAX,[h(make('add',1n),0,1,'ok',MAX)]).witness,null);
 const args=MODE==='wasm'?{mode:MODE,module:await WebAssembly.compile(fs.readFileSync(process.argv[3])),memory:new WebAssembly.Memory({initial:6,maximum:6,shared:true})}:{mode:MODE,buffer:new SharedArrayBuffer(8)};
 assert(['wasm','js'].includes(MODE));const a=await adapter({...args,id:-1});const gate=new SharedArrayBuffer(12),g=new Int32Array(gate);
 const workers=Array.from({length:N},(_,id)=>new Worker(new URL(import.meta.url),{workerData:{...args,id,gate}}));
 function receive(w){return new Promise((resolve,reject)=>{const fail=e=>{w.off('message',done);reject(e);};const done=x=>{w.off('error',fail);resolve(x);};w.once('error',fail);w.once('message',done);});}
 let seed=0x5deece66;function rnd(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;}
 const ops=['load','store','cas','add','sub','and','or','xor','swap'],values=[MIN,MIN+1n,-2n,-1n,0n,1n,2n,MAX-1n,MAX];
 let count=0,overlap=0,states=0,controls=0,statuses={};const logs=[];
 try{
   assert.deepEqual(await Promise.all(workers.map(receive)),Array(N).fill('ready'));
   for(let round=0;round<ROUNDS;round++){
     const initial=values[round%values.length];a.reset(initial);Atomics.store(g,0,0);Atomics.store(g,1,0);
     const qs=Array.from({length:N},(_,id)=>Array.from({length:3},(_,j)=>{
       const op=ops[(round+id*3+j)%ops.length];return make(op,values[rnd(values.length)],values[rnd(values.length)],rnd(7)-1,rnd(7)-1);
     }));
     const results=Promise.all(workers.map(receive));workers.forEach((w,id)=>w.postMessage({round,qs:qs[id]}));
     const deadline=Date.now()+5000;while(Atomics.load(g,1)!==N){if(Date.now()>deadline)throw Error('gate deadline');await new Promise(r=>setTimeout(r,1));}
     Atomics.store(g,2,round+1);Atomics.notify(g,2);
     const history=(await results).flat(),final=a.read();const result=check(initial,final,history);
     assert(result.witness!==null,`nonlinearizable round ${round}`);states+=result.explored;count+=history.length;
     if(history.some((x,i)=>history.some((y,j)=>i!==j&&x.start<y.end&&y.start<x.end)))overlap++;
     for(const h of history)statuses[h.status]=(statuses[h.status]??0)+1;
     const mutated=history.map((h,i)=>i===0?{...h,prior:MAX+1n}:h);assert.equal(check(initial,final,mutated).witness,null);controls++;
     logs.push({round,initial,final,history,witness:result.witness});
   }
   fs.writeFileSync(process.argv[MODE==='wasm'?4:3],JSON.stringify(logs,(_,v)=>typeof v==='bigint'?v.toString():v)+'\n');
   console.log(JSON.stringify({mode:MODE,histories:ROUNDS,operations:count,overlap,explored:states,mutatedReceiptsRejected:controls,statuses,handwrittenControls:4}));
 }finally{await Promise.all(workers.map(w=>w.terminate()));}
}
