// HOST ONLY: actual Clang-emitted shared-memory WebAssembly, Node workers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
const READS=50000, WRITES=5000, N=2;
async function instantiate(module,memory){return (await WebAssembly.instantiate(module,{env:{memory}})).exports;}
if (!isMainThread) {
    const {module,memory,id,gate}=workerData;
    const e=await instantiate(module,memory), g=new Int32Array(gate);
    e.__stack_pointer.value=196608+65536*id;
    Atomics.add(g,0,1); Atomics.wait(g,1,0);
    let last=0n;
    for(let i=0;i<READS;i++) {
        const v=e.read_snapshot(id);
        assert(v>=last&&v<=BigInt(WRITES),`invalid snapshot ${v}`); last=v;
    }
    parentPort.postMessage(READS);
} else {
    const module=await WebAssembly.compile(fs.readFileSync(process.argv[2]));
    const memory=new WebAssembly.Memory({initial:4,maximum:4,shared:true});
    const e=await instantiate(module,memory); assert(e.__stack_pointer.value<=131072); e.init();
    assert.equal(e.read_snapshot(N),-1n); assert.equal(e.read_snapshot(0),0n);
    const gate=new SharedArrayBuffer(8), g=new Int32Array(gate);
    const workers=Array.from({length:N},(_,id)=>new Worker(new URL(import.meta.url),{workerData:{module,memory,id,gate}}));
    const results=workers.map(w=>new Promise((resolve,reject)=>{
        let count; w.on('message',m=>count=m); w.once('error',reject);
        w.once('exit',code=>code===0&&count===READS?resolve(count):reject(Error('worker failed')));
    }));
    try {
        const end=Date.now()+10000;
        while(Atomics.load(g,0)!==N) if(Date.now()>end) throw Error('startup timeout');
        Atomics.store(g,1,1); Atomics.notify(g,1);
        assert.equal(e.step(),0);
        for(let v=1;v<=WRITES;v++) {
            assert.equal(e.publish(BigInt(v)),1); assert.equal(e.publish(BigInt(v)),0);
            let progress; while((progress=e.step())===1) if(Date.now()>end) throw Error('drain timeout');
            assert.equal(progress,2);
        }
        const counts=await Promise.all(results);
        for(let i=0;i<N;i++) assert.equal(e.read_snapshot(i),BigInt(WRITES));
        console.log(`PASS: ${counts.reduce((a,b)=>a+b,0)} Wasm reads, ${WRITES} publications`);
    } finally {await Promise.all(workers.map(w=>w.terminate()));}
}
