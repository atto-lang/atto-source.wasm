import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../scripts/verify-vrtl-lifecycle-wasm.mjs',import.meta.url));
const blob='b2e900250142f1d2b0a05d503427c1da5e1d5aec';
const run=(args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:5000});
test('artifact verifier fails closed for missing and noncanonical inputs',()=>{
  const missing=run([]);
  assert.notEqual(missing.status,0);
  assert.match(missing.stderr,/Usage:/);
  const wrong=run(['missing.wasm','missing.atto','0'.repeat(64),'0'.repeat(40)]);
  assert.notEqual(wrong.status,0);
  assert.match(wrong.stderr,/canonical lifecycle blob required/);
});
test('unreviewed compiler digest rejected before compilation',()=>{
  const dir=mkdtempSync(join(tmpdir(),'vrtl-artifact-'));
  try{
    const compiler=join(dir,'compiler.wasm'), source=join(dir,'source.atto');
    writeFileSync(compiler,Buffer.from([0,97,115,109,1,0,0,0]));
    writeFileSync(source,'not a canonical fixture');
    const got=run([compiler,source,'0'.repeat(64),blob]);
    assert.notEqual(got.status,0);
    assert.match(got.stderr,/unreviewed compiler digest/);
    assert.doesNotMatch(got.stdout,/"status":"PASS"/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
