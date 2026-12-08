import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runBoundedOwnershipChild as run} from './bounded-ownership-child.mjs';

test('bounded compiler subprocess rejects hang, flood, failure, and sanitizes environment',()=>{
  const dir=mkdtempSync(join(tmpdir(),'atto-cbc-'));
  const path=join(dir,'candidate.mjs');
  const invoke=(source,limits)=>{writeFileSync(path,source);return run(path,[],limits);};
  try{
    const ok=invoke('console.log("ready")');assert.equal(ok.ok,true);assert.equal(ok.stdout,'ready\n');
    // Valid Wasm module with an infinite-loop start function; JS timers cannot stop it.
    const bytes=[0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,8,1,0,10,9,1,7,0,3,64,12,0,11,11];
    assert.ok(WebAssembly.validate(Uint8Array.from(bytes)));
    assert.equal(invoke('new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from('+JSON.stringify(bytes)+'))) ',{timeout:250}).reason,'ETIMEDOUT');
    assert.equal(invoke('process.stdout.write("x".repeat(100000))',{maxBuffer:4096}).reason,'ENOBUFS');
    assert.equal(invoke('process.exit(7)').reason,'NONZERO_EXIT');
    const previous=process.env.CBC_TEST_SECRET;process.env.CBC_TEST_SECRET='not-forwarded';
    try{assert.equal(invoke('console.log(process.env.CBC_TEST_SECRET===undefined)').stdout,'true\n');}
    finally{if(previous===undefined)delete process.env.CBC_TEST_SECRET;else process.env.CBC_TEST_SECRET=previous;}
    assert.throws(()=>run(path,[],{timeout:0}));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
