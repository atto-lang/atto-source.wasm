import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {runIsolatedCoreGuest} from '../src/isolated-runner.mjs';
const compiler=process.env.ATTOC;
const digest=process.env.ATTOC_SHA256;
assert.ok(compiler&&isAbsolute(compiler),'absolute real compiler required');
assert.match(digest??'',/^[a-f0-9]{64}$/);
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(await readFile(compiler)),digest,'compiler digest mismatch');
const dir=await mkdtemp(join(tmpdir(),'atto-fixed-match-host-'));
const wrap=(left,right,flag)=>`fnc choose(bool flag): int {
 val int result = match flag over
 on true -> { ${left} }
 on false -> { ${right} }
 end;
 return result;
 } pub fnc main(): int { return choose(${flag}); }`;
const positives=[
 [wrap('val int local = 7; return local;','const int local = 9; return local;',true),7n],
 [wrap('val int local = 7; return local;','const int local = 9; return local;',false),9n],
 [wrap('const int local = 40; return local + 2;','return 0;',true),42n],
 [wrap('int local = 42; return local;','return 0;',true),42n]
];
const negatives=[
 [wrap('let int local = 7; return local;','return 0;',true),'E_MATCH_VALUE'],
 [wrap('const bool local = true; return local;','return 0;',true),'E_MATCH_VALUE'],
 [wrap('const local = 7; return local;','return 0;',true),'E_MATCH_VALUE'],
 [wrap('const int local = true; return local;','return 0;',true),'E_TYPE']
];
try {
 for(const [i,[source,expected]] of positives.entries()){
  const src=join(dir,'p'+i+'.atto'),out=join(dir,'p'+i+'.wasm');
  await writeFile(src,source);
  const r=spawnSync(compiler,[src,'-o',out],{encoding:'utf8',timeout:30000});
  assert.ifError(r.error);assert.equal(r.status,0,r.stderr);
  const bytes=await readFile(out);
  // Exercise the production core-host admission and disposable worker,
  // not a direct WebAssembly.instantiate fallback.
  const result=await runIsolatedCoreGuest(bytes,{expectedSha256:sha(bytes),timeoutMs:10000});
  assert.equal(result.value,expected);
  assert.equal(result.admission.imports,0);
  assert.equal(result.admission.hostCapabilities,0);
  console.log(JSON.stringify({case:i,guest_sha256:sha(bytes),value:String(result.value)}));
 }
 for(const [i,[source,diagnostic]] of negatives.entries()){
  const src=join(dir,'n'+i+'.atto'),out=join(dir,'n'+i+'.wasm');
  await writeFile(src,source);
  const r=spawnSync(compiler,[src,'-o',out],{encoding:'utf8',timeout:30000});
  assert.ifError(r.error);assert.equal(r.status,1,r.stderr);
  assert.ok(r.stderr.includes(diagnostic),r.stderr);
  await assert.rejects(access(out),{code:'ENOENT'});
 }
 assert.equal(sha(await readFile(compiler)),digest,'compiler changed during replay');
 console.log('RUST_FIXED_MATCH_CORE_HOST_PASS positives=4 negatives=4');
} finally {await rm(dir,{recursive:true,force:true});}
