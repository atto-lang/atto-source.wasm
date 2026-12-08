// Actual pinned upstream compiler and isolated browser consumer, not an independent Wasm compiler.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
import {admit_browser_guest} from '../src/browser-tenant-guest-admission.mjs';
import {runCanonicalGuest} from '../src/browser-tenant-runtime.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
if(!isMainThread){
  try{
    assert.equal(Object.keys(process.env).length,0);
    const {bytes,pin}=workerData;
    if(sha(bytes)!==pin)throw Error('E_PIN: stale artifact pin');
    const admitted=admit_browser_guest(bytes);
    assert.equal(sha(admitted.bytes),pin);
    assert.deepEqual(admitted.imports,[]);
    assert.equal(admitted.actors,false);
    const result=runCanonicalGuest({actorNames:[],instantiate:()=>new WebAssembly.Instance(admitted.module,{})});
    assert.equal(result.ok,true,result.message);
    parentPort.postMessage({ok:true,value:result.value});
  }catch(error){parentPort.postMessage({ok:false,error:String(error?.message||error)});}
}else{
  const [compiler]=process.argv.slice(2);
  assert.ok(compiler&&process.argv.length===3,'expected pinned attoc path');
  const raw=await readFile(new URL('../fixtures/incremental-scalar-call-order-v1.json',import.meta.url));
  const blob=createHash('sha1').update(Buffer.from('blob '+raw.length+'\0')).update(raw).digest('hex');
  assert.equal(blob,'db5f2bdce2878ea7b1376b62cbb2b6ef930da61b');
  const cases=JSON.parse(raw).cases;
  assert.equal(cases.length,48);
  assert.equal(new Set(cases.map(c=>c.id)).size,48);
  const temp=await mkdtemp(join(tmpdir(),'atto-scalar-consumer-'));
  function execute(bytes,pin){
    return new Promise((resolve,reject)=>{
      const w=new Worker(new URL(import.meta.url),{workerData:{bytes,pin},env:{},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:32}});
      let done=false;
      const finish=(e,v)=>{if(done)return;done=true;clearTimeout(timer);w.terminate().then(()=>e?reject(e):resolve(v),reject);};
      const timer=setTimeout(()=>finish(Error('deadline')),5000);
      w.once('message',m=>m.ok?finish(null,m.value):finish(Error(m.error)));
      w.once('error',e=>finish(e));w.once('exit',()=>finish(Error('worker exited without result')));
    });
  }
  let count=0,stale=0,strict=0,prior;
  try{
    for(const c of cases){
      assert.match(c.id,/^order-[0-9]{2}-(original|swapped)$/);
      assert.equal(c.expected_exit,c.id.endsWith('-swapped')?210:120);
      const src=join(temp,c.id+'.atto');
      await writeFile(src,c.source);
      const outputs=[];
      for(const suffix of ['a','b']){
        const out=join(temp,c.id+'-'+suffix+'.wasm');
        const p=spawnSync(resolve(compiler),[src,'-o',out],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});
        assert.ifError(p.error);assert.equal(p.status,0,c.id+' '+p.stderr);
        outputs.push(await readFile(out));
      }
      assert.deepEqual(outputs[0],outputs[1]);
      const pin=sha(outputs[0]);
      for(const bytes of outputs){assert.equal(await execute(bytes,pin),String(c.expected_exit));count++;}
      await assert.rejects(runIsolatedCoreGuest(outputs[0],{expectedSha256:pin,timeoutMs:5000}),/exactly one privately defined, bounded linear memory/);strict++;
      if(prior&&prior.expected!==c.expected_exit){
        assert.notEqual(pin,prior.pin);
        await assert.rejects(execute(outputs[0],prior.pin),/E_PIN/);stale++;
      }
      prior={pin,expected:c.expected_exit};
    }
    assert.equal(count,96);assert.equal(strict,48);assert.equal(stale,47);
    console.log('WASM_SHARED_SCALAR_CONSUMER_PASS cases=48 executions=96 strict=48 stale=47');
  }finally{await rm(temp,{recursive:true,force:true});}
}
