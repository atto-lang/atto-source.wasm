import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {runBoundedOwnershipChild as run} from './bounded-ownership-child.mjs';

test('bounded compiler group rejects hang, flood, failure, and sanitizes environment',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-cbc-'));
  const path=join(dir,'candidate.mjs');
  const invoke=(source,limits)=>{writeFileSync(path,source);return run(path,[],limits);};
  try{
    const ok=await invoke('console.log("ready")');assert.equal(ok.ok,true);assert.equal(ok.stdout,'ready\n');
    const bytes=[0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,8,1,0,10,9,1,7,0,3,64,12,0,11,11];
    assert.ok(WebAssembly.validate(Uint8Array.from(bytes)));
    assert.equal((await invoke('new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from('+JSON.stringify(bytes)+'))) ',{timeout:500})).reason,'ETIMEDOUT');
    const flood=await invoke('console.log("partial PASS");process.stderr.write("x".repeat(100000))',{maxBuffer:4096});
    assert.equal(flood.reason,'ENOBUFS');assert.equal(Object.hasOwn(flood,'stdout'),false);
    assert.equal((await invoke('process.exit(7)')).reason,'NONZERO_EXIT');
    const previous=process.env.CBC_TEST_SECRET;process.env.CBC_TEST_SECRET='not-forwarded';
    try{assert.equal((await invoke('console.log(process.env.CBC_TEST_SECRET===undefined)')).stdout,'true\n');}
    finally{if(previous===undefined)delete process.env.CBC_TEST_SECRET;else process.env.CBC_TEST_SECRET=previous;}
    assert.throws(()=>run(path,[],{timeout:0}));
    const spawned=join(dir,'spawned'),late=join(dir,'late');
    const descendant=`require('node:fs').writeFileSync(${JSON.stringify(spawned)},'yes');setTimeout(()=>require('node:fs').writeFileSync(${JSON.stringify(late)},'escaped'),1200);`;
    const result=await invoke(`import {spawn} from 'node:child_process';spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:'inherit'});setInterval(()=>{},1000);`,{timeout:500});
    assert.equal(result.reason,'ETIMEDOUT');assert.ok(existsSync(spawned),'descendant did not start');
    await sleep(1400);assert.equal(existsSync(late),false,'descendant survived group kill');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
