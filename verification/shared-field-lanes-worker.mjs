import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { indexLoanLayoutV1 } from '../src/index-loan-ranges-v1.mjs';

const rounds=1000,count=128,base=16,stride=8;
if (!isMainThread) {
  const {module,memory,offset,id}=workerData;
  const instance=new WebAssembly.Instance(module,{env:{memory}});
  // Each instance needs a distinct downward-growing guest stack.
  // Test fixture reserves [4096,32768) and [32768,65536), disjoint from payload.
  assert.ok(instance.exports.__stack_pointer instanceof WebAssembly.Global);
  instance.exports.__stack_pointer.value=(id+1)*32768;
  const flags=new Int32Array(memory.buffer,0,3);
  for(let epoch=1;epoch<=rounds;epoch++) {
    let current=Atomics.load(flags,0);
    while(current<epoch){
      if(Atomics.wait(flags,0,current,5000)==='timed-out') throw new Error('worker admission timeout');
      current=Atomics.load(flags,0);
    }
    assert.equal(current,epoch);
    instance.exports.write_lane(base,count,stride,offset,epoch*1024+id*256);
    Atomics.store(flags,id+1,epoch); Atomics.notify(flags,id+1);
  }
  parentPort.postMessage('done');
} else {
  const module=new WebAssembly.Module(readFileSync(process.argv[2]));
  const memory=new WebAssembly.Memory({initial:2,maximum:2,shared:true});
  const layout=indexLoanLayoutV1(BigInt(base),BigInt(count),BigInt(stride),0n,4n);
  assert.equal(layout.fieldRangesDisjoint(0n,BigInt(count),4n,4n,0n,BigInt(count)),true);
  const bytes=new Uint8Array(memory.buffer), flags=new Int32Array(memory.buffer,0,3);
  bytes.fill(0xA5,12);
  const workers=[0,1].map(id=>new Worker(new URL(import.meta.url),{workerData:{module,memory,id,offset:id*4}}));
  const completed=workers.map(w=>new Promise((resolve,reject)=>{
    w.once('error',reject); w.once('exit',code=>code===0?resolve():reject(new Error(`worker exit ${code}`)));
  }));
  // Attach rejection handlers before blocking in Atomics.wait.
  for(const p of completed)p.catch(()=>{});
  let checks=0;
  try {
    const view=new DataView(memory.buffer);
    for(let epoch=1;epoch<=rounds;epoch++) {
      Atomics.store(flags,0,epoch); Atomics.notify(flags,0);
      for(let id=0;id<2;id++) {
        let current=Atomics.load(flags,id+1);
        while(current<epoch){
          if(Atomics.wait(flags,id+1,current,5000)==='timed-out') throw new Error('receipt timeout');
          current=Atomics.load(flags,id+1);
        }
        assert.equal(current,epoch);
      }
      for(let i=0;i<count;i++)for(let id=0;id<2;id++){
        assert.equal(view.getUint32(base+i*stride+id*4,true),epoch*1024+id*256+i); checks++;
      }
      assert.ok(bytes.slice(12,16).every(x=>x===0xA5));
      assert.ok(bytes.slice(base+count*stride,base+count*stride+16).every(x=>x===0xA5));
    }
    await Promise.all(completed);
    assert.equal(checks,256000);
    console.log(`epochs=${rounds} receipts=${rounds*2} payload_checks=${checks}`);
  } finally { await Promise.all(workers.map(w=>w.terminate())); }
}
