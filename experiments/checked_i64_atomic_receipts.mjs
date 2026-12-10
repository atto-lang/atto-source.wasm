// HOST_ONLY: exercise actual shared-memory Wasm kernel, not Atto guest lowering.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
const N=4, MIN=-(1n<<63n), MAX=(1n<<63n)-1n;
const instantiate=async(module,memory)=>(await WebAssembly.instantiate(module,{env:{memory}})).exports;
if(!isMainThread){
  const {module,memory,id,gate,count}=workerData;
  const e=await instantiate(module,memory),g=new Int32Array(gate);
  e.__stack_pointer.value=196608+65536*id;
  Atomics.add(g,0,1);Atomics.notify(g,0);Atomics.wait(g,1,0);
  const receipts=[];
  for(let i=0;i<count;i++){
    assert.equal(e.checked_rmw(0,1n,(i+id)%5,id),0);
    receipts.push(e.receipt(id));
  }
  parentPort.postMessage(receipts);
}else{
  const module=await WebAssembly.compile(fs.readFileSync(process.argv[2]));
  const memory=new WebAssembly.Memory({initial:6,maximum:6,shared:true});
  const e=await instantiate(module,memory);
  assert(e.__stack_pointer.value<=131072);
  const snap=()=>Array.from({length:N},(_,i)=>e.receipt(i));
  const starts=[MIN,MIN+1n,-1n,0n,1n,MAX-1n,MAX];
  let cases=0;
  for(const a of starts)for(const b of starts)for(let slot=-1;slot<=N;slot++)for(let o=-1;o<=5;o++)for(let op=0;op<9;op++){
    e.init(0n);
    for(let j=0;j<N;j++){e.checked_store(BigInt(j+100),4);assert.equal(e.checked_load(4,j),0);}
    assert.equal(e.checked_store(a,4),0);
    const before=snap(),want=before.slice();let next=a,status=0;
    const valid=slot>=0&&slot<N&& (op===0?[0,1,4].includes(o):op===1?[0,2,4].includes(o):o>=0&&o<=4);
    if(!valid) status=2;
    else if(op===0)want[slot]=a;
    else if(op===1)next=b;
    else if(op===2){want[slot]=a;if(a===b)next=42n;else status=3;}
    else {
      next=[a+b,a-b,a&b,a|b,a^b,b][op-3];
      if(next<MIN||next>MAX){next=a;status=1;}else want[slot]=a;
    }
    // Store has no receipt parameter. Test invalid order independently of slot.
    if(op===1){status=[0,2,4].includes(o)?0:2;next=status===0?b:a;}
    const got=op===0?e.checked_load(o,slot):op===1?e.checked_store(b,o):op===2?e.checked_cas(b,42n,o,0,slot):e.checked_rmw(op-3,b,o,slot);
    assert.equal(got,status,`status op=${op} slot=${slot} order=${o}`);
    assert.equal(e.observe(),next);assert.deepEqual(snap(),want,`receipt isolation op=${op} slot=${slot} order=${o}`);cases++;
  }
  assert.equal(cases,18522);console.log(`PASS receipt-slot cases=${cases}`);
  e.init(0n);const gate=new SharedArrayBuffer(8),g=new Int32Array(gate),count=4096;
  const workers=Array.from({length:N},(_,id)=>new Worker(new URL(import.meta.url),{workerData:{module,memory,id,gate,count}}));
  const reports=Promise.all(workers.map(w=>new Promise((resolve,reject)=>{let result;w.on('message',m=>result=m);w.once('error',reject);w.once('exit',c=>c===0&&result?resolve(result):reject(Error('worker exit '+c)));})));
  reports.catch(()=>{});
  try{
    const deadline=Date.now()+10000;
    while(Atomics.load(g,0)!==N){if(Date.now()>deadline)throw Error('worker startup timeout');await new Promise(r=>setTimeout(r,1));}
    Atomics.store(g,1,1);Atomics.notify(g,1);
    const all=(await reports).flat().sort((a,b)=>a<b?-1:a>b?1:0);
    assert.equal(all.length,N*count);for(let i=0;i<all.length;i++)assert.equal(all[i],BigInt(i));
    assert.equal(e.observe(),BigInt(N*count));console.log(`PASS concurrent exclusive receipts=${all.length}`);
  }finally{await Promise.all(workers.map(w=>w.terminate()));}
}
