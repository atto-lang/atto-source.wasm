import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {admitPinnedBrowserGuest} from '../src/pinned-browser-guest.mjs';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
import {runCanonicalGuest} from '../src/browser-tenant-runtime.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
if(!isMainThread){
 try{
  assert.equal(Object.keys(process.env).length,0);
  const a=await admitPinnedBrowserGuest(workerData.bytes,workerData.pin);
  assert.deepEqual(a.imports,[]);assert.equal(a.actors,false);
  const r=runCanonicalGuest({actorNames:[],instantiate:()=>new WebAssembly.Instance(a.module,{})});
  assert.equal(r.ok,true,r.message);parentPort.postMessage({ok:true,value:r.value});
 }catch(e){parentPort.postMessage({ok:false,error:String(e.message)});}
}else{
 const dir=process.argv[2];assert.ok(dir);
 const [cold,warm,edit,rollback]=await Promise.all(['cold','warm','edit','rollback'].map(n=>readFile(dir+'/'+n+'.wasm')));
 assert.deepEqual(cold,warm);assert.deepEqual(cold,rollback);assert.notDeepEqual(cold,edit);
 const cp=hash(cold),ep=hash(edit);
 function run(bytes,pin){return new Promise((resolve,reject)=>{
  const w=new Worker(new URL(import.meta.url),{workerData:{bytes,pin},env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:32}});
  let done=false;const finish=(err,value)=>{if(done)return;done=true;clearTimeout(timer);w.terminate().then(()=>err?reject(err):resolve(value),reject);};
  const timer=setTimeout(()=>finish(Error('deadline')),5000);
  w.once('message',m=>m.ok?finish(null,m.value):finish(Error(m.error)));w.once('error',finish);w.once('exit',()=>finish(Error('worker exited')));
 });}
 for(const [bytes,pin,value] of [[cold,cp,'42'],[warm,cp,'42'],[edit,ep,'63'],[rollback,cp,'42']])assert.equal(await run(bytes,pin),value);
 await assert.rejects(run(edit,cp),/E_PIN/);await assert.rejects(run(rollback,ep),/E_PIN/);
 await assert.rejects(runIsolatedCoreGuest(cold,{expectedSha256:cp,timeoutMs:5000}),/exactly one privately defined, bounded linear memory/);
 console.log('PINNED_INCREMENTAL_CONSUMER actual_guests=42/42/63/42 stale_pins=2 native_abi_denial=1');
}
