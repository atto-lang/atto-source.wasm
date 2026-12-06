// HOST_ONLY: actual Clang wasm32 shared-memory kernel; not compiled Atto source.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
const N=4,capacity=4096,attempts=2048,MIN=-(1n<<63n),MAX=(1n<<63n)-1n;
async function instantiate(module,memory){return (await WebAssembly.instantiate(module,{env:{memory}})).exports;}
if(!isMainThread){
  const {module,memory,gate,id,start,add}=workerData;
  const e=await instantiate(module,memory),g=new Int32Array(gate);
  e.__stack_pointer.value=196608+65536*id;
  assert.equal(e.observe(),start);
  Atomics.add(g,0,1);Atomics.notify(g,0);
  Atomics.wait(g,1,0);
  const observed=[];let overflow=0;
  for(let i=0;i<attempts;i++){
    const status=e.checked_rmw(add?0:1,1n,(i+id)%5,id);
    if(status===0)observed.push(e.receipt(id));
    else{assert.equal(status,1);assert.equal(e.observe(),add?MAX:MIN);overflow++;}
  }
  parentPort.postMessage({observed,overflow});
}else{
  const module=await WebAssembly.compile(fs.readFileSync(process.argv[2]));
  async function fresh(){
    const memory=new WebAssembly.Memory({initial:6,maximum:6,shared:true});
    const e=await instantiate(module,memory);
    assert(e.__stack_pointer.value<=131072);
    return {memory,e};
  }
  const {e}=await fresh();
  const matrix=['10000','11000','10000','11000','11001'];
  let pairs=0;
  for(let s=-1;s<=5;s++)for(let f=-1;f<=5;f++){
    e.init(42n);assert.equal(e.checked_load(4,0),0);assert.equal(e.receipt(0),42n);
    const allowed=s>=0&&s<5&&f>=0&&f<5&&matrix[s][f]==='1';
    if(allowed){
      assert.equal(e.checked_cas(41n,99n,s,f,0),3);assert.equal(e.receipt(0),42n);assert.equal(e.observe(),42n);
      assert.equal(e.checked_cas(42n,7n,s,f,0),0);assert.equal(e.receipt(0),42n);assert.equal(e.observe(),7n);
    }else{
      assert.equal(e.checked_cas(42n,7n,s,f,0),2);assert.equal(e.receipt(0),42n);assert.equal(e.observe(),42n);
    }
    pairs++;
  }
  for(let o=-1;o<=5;o++){
    e.init(42n);
    assert.equal(e.checked_load(o,0),[0,1,4].includes(o)?0:2);
    assert.equal(e.checked_store(43n,o),[0,2,4].includes(o)?0:2);
    assert.equal(e.observe(),[0,2,4].includes(o)?43n:42n);
    for(let op=0;op<=5;op++){
      e.init(6n);
      const valid=o>=0&&o<=4;
      assert.equal(e.checked_rmw(op,3n,o,0),valid?0:2);
      assert.equal(e.observe(),valid?[9n,3n,2n,7n,5n,3n][op]:6n);
      assert.equal(e.receipt(0),valid?6n:0n);
    }
  }
  e.init(42n);
  assert.equal(e.checked_cas(42n,7n,4,4,N),2);
  assert.equal(e.checked_rmw(0,1n,4,N),2);
  assert.equal(e.checked_rmw(6,1n,4,0),2);
  assert.equal(e.checked_load(4,N),2);assert.equal(e.observe(),42n);
  for(let o=0;o<=4;o++){
    e.init(MAX);assert.equal(e.checked_rmw(0,1n,o,0),1);assert.equal(e.observe(),MAX);assert.equal(e.receipt(0),0n);
    e.init(MIN);assert.equal(e.checked_rmw(1,1n,o,0),1);assert.equal(e.observe(),MIN);
    e.init(0n);assert.equal(e.checked_rmw(1,MIN,o,0),1);assert.equal(e.observe(),0n);
    e.init(MIN);assert.equal(e.checked_rmw(1,MIN,o,0),0);assert.equal(e.receipt(0),MIN);assert.equal(e.observe(),0n);
  }
  const values=[MIN,MIN+1n,MIN/2n,-2n,-1n,0n,1n,2n,MAX/2n,MAX-1n,MAX];
  let wideCases=0;
  for(const a of values)for(const b of values)for(let o=-1;o<=5;o++)for(const sub of [false,true]){
    e.init(a);assert.equal(e.checked_load(4,0),0);
    const x=BigInt.asUintN(64,a),y=BigInt.asUintN(64,b),z=BigInt.asUintN(64,sub?x-y:x+y);
    const sx=x>>63n,sy=y>>63n,sz=z>>63n,overflow=(sub?sx!==sy:sx===sy)&&sx!==sz;
    const invalid=o<0||o>4;
    assert.equal(e.checked_rmw(sub?1:0,b,o,0),invalid?2:overflow?1:0);
    assert.equal(e.receipt(0),a);assert.equal(e.observe(),invalid||overflow?a:BigInt.asIntN(64,z));
    wideCases++;
  }
  assert.equal(wideCases,1694);console.log('WASM_ATOMIC_WIDE_PASS cases='+wideCases);
  const starts=[MIN,MIN+1n,-1n,0n,1n,MAX-1n,MAX];
  const requests=[[0,0n,0n,4,4],
    [0,0n,0n,-1,4],
    [0,0n,0n,2,4],
    [1,0n,0n,4,4],
    [1,MIN,0n,4,4],
    [1,MAX,0n,4,4],
    [1,17n,0n,1,4],
    [2,0n,0n,4,4],
    [2,MAX,0n,4,4],
    [2,17n,0n,5,4],
    [3,0n,1n,4,4],
    [3,MAX,MIN,4,4],
    [3,MIN,MAX,4,4],
    [3,0n,17n,0,4],
    [4,1n,0n,4,4],
    [4,-1n,0n,4,4],
    [4,MIN,0n,4,4],
    [4,MAX,0n,4,4],
    [4,1n,0n,-1,4],
    [5,1n,0n,4,4],
    [5,-1n,0n,4,4],
    [5,MIN,0n,4,4],
    [5,MAX,0n,4,4],
    [5,1n,0n,5,4],
    [6,MIN,0n,4,4],
    [6,0n,0n,4,4],
    [7,MAX,0n,4,4],
    [7,-1n,0n,4,4],
    [8,-1n,0n,4,4],
    [8,MIN,0n,4,4],
    [6,17n,0n,5,4],
    [8,17n,0n,-1,4]];
  // Status: 0 success, 1 invalid, 2 overflow, 3 mismatch (canonical census).
  function oracle(x,[op,a,b,o,f]){
    const mask=[1,3,1,3,19];
    const valid=op===0?[0,1,4].includes(o):op===1?[0,2,4].includes(o):
      op===3?o>=0&&o<=4&&f>=0&&f<=4&&((mask[o]>>f)&1)!==0:o>=0&&o<=4;
    if(!valid)return [1,0n,x];
    let next=x;
    switch(op){
      case 0:break;
      case 1:return [0,0n,a];
      case 2:next=a;break;
      case 3:if(x!==a)return [3,x,x];next=b;break;
      case 4:case 5: {
        // Independent sign-bit overflow check over unsigned 64-bit patterns.
        const u=BigInt.asUintN(64,x),v=BigInt.asUintN(64,a),z=BigInt.asUintN(64,op===4?u+v:u-v);
        if((op===4?(u>>63n)===(v>>63n):(u>>63n)!==(v>>63n))&&(u>>63n)!==(z>>63n))return [2,0n,x];
        next=BigInt.asIntN(64,z);break;
      }
      case 6:next=x&a;break;
      case 7:next=x|a;break;
      case 8:next=x^a;break;
      default:throw Error('unknown operation');
    }
    return [0,x,next];
  }
  const reset=x=>e.init(x),observe=()=>e.observe();
  function actual([op,a,b,o,f]){
    const prior=e.receipt(0);
    const status=op===0?e.checked_load(o,0):op===1?e.checked_store(a,o):
      op===3?e.checked_cas(a,b,o,f,0):e.checked_rmw([5,0,1,2,3,4][op===2?0:op-3],a,o,0);
    // Rejected invocations and stores must preserve the physical receipt slot.
    if(status===1||status===2||op===1)assert.equal(e.receipt(0),prior,'receipt slot changed');
    if(status===0)return [0,op===1?0n:e.receipt(0)];
    if(status===1)return [2,0n];
    if(status===2)return [1,0n];
    if(status===3)return [3,e.receipt(0)];
    throw Error('unexpected status '+status);
  }
  let histories=0,transitions=0;const statuses=[0,0,0,0];
  for(const initial of starts)for(const a of requests)for(const b of requests)for(const c of requests){
    reset(initial);let state=initial;
    for(const q of [a,b,c]){
      const [status,receipt,next]=oracle(state,q),got=actual(q);
      assert.equal(got[0],status,'sequence status');
      assert.equal(got[1],receipt,'sequence receipt');
      assert.equal(observe(),next,'sequence state');
      statuses[status]++;state=next;transitions++;
    }
    histories++;
  }
  assert.equal(histories,229376);assert.equal(transitions,688128);
  assert.deepEqual(statuses,[391572,193536,49669,53351]);
  console.log('WASM_EXHAUSTIVE_SEQUENCE_PASS histories='+histories+' transitions='+transitions+' statuses='+statuses.join(','));
  console.log('PASS '+pairs+' CAS order pairs and scalar boundary checks');
  for(const add of [true,false]){
    const {e,memory}=await fresh(),gate=new SharedArrayBuffer(8),g=new Int32Array(gate);
    const start=add?MAX-BigInt(capacity):MIN+BigInt(capacity);e.init(start);
    const workers=Array.from({length:N},(_,id)=>new Worker(new URL(import.meta.url),{workerData:{module,memory,gate,id,start,add}}));
    try{
      const reports=Promise.all(workers.map(w=>new Promise((resolve,reject)=>{let report;w.on('message',m=>report=m);w.once('error',reject);w.once('exit',c=>c===0&&report?resolve(report):reject(Error('worker exit '+c)));})));
      reports.catch(()=>{});
      const deadline=Date.now()+10000;
      while(Atomics.load(g,0)!==N){if(Date.now()>deadline)throw Error('startup deadline');await new Promise(r=>setTimeout(r,1));}
      Atomics.store(g,1,1);Atomics.notify(g,1);
      const done=await reports,observed=done.flatMap(x=>x.observed),seen=new Set(observed);
      assert.equal(observed.length,capacity);assert.equal(seen.size,capacity);
      for(let i=0;i<capacity;i++)assert(seen.has(add?start+BigInt(i):start-BigInt(i)));
      assert.equal(done.reduce((n,x)=>n+x.overflow,0),N*attempts-capacity);
      assert.equal(e.observe(),add?MAX:MIN);
      console.log('PASS '+(add?'add':'sub')+': '+capacity+' unique successes, '+(N*attempts-capacity)+' rejected overflows');
    }finally{await Promise.all(workers.map(w=>w.terminate()));}
  }
}
