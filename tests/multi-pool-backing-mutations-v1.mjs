import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,cpSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const source=readFileSync('src/multi-pool-scoped-backing-v1.mjs','utf8');
const root=mkdtempSync(join(tmpdir(),'atto-bank-controls-'));
try {
 mkdirSync(join(root,'src'));mkdirSync(join(root,'tests'));
 cpSync('src/multi-pool-reservation-ledger-v1.mjs',join(root,'src/multi-pool-reservation-ledger-v1.mjs'));
 cpSync('tests/multi-pool-backing-history-v1.mjs',join(root,'tests/multi-pool-backing-history-v1.mjs'));
 const path=join(root,'src/multi-pool-scoped-backing-v1.mjs');
 const run=()=>spawnSync(process.execPath,[join(root,'tests/multi-pool-backing-history-v1.mjs')],{encoding:'utf8',timeout:60000,maxBuffer:1048576});
 writeFileSync(path,source);
 let baseline=run();assert.equal(baseline.status,0,baseline.stderr);assert.equal(baseline.stderr,'');
 const rows=baseline.stdout.trim().split('\n').map(JSON.parse);assert.equal(rows.length,2);
 assert.deepEqual({...rows[0],mode:rows[1].mode},rows[1]);
 for(const [name,from,to] of [
  ['missing-scrub','fill(bytes,0,base,base+lengths[i]);','void base;'],
  ['overlap-slots','return s*stride+offsets[p]+offset;','return offsets[p]+offset;'],
  ['closed-admission','if(closed)return null;','if(false)return null;']
 ]){
  assert(source.includes(from));writeFileSync(path,source.replace(from,to));
  let r=run();assert.equal(r.status,1,name);assert.equal(r.signal,null,name);
  assert.match(r.stderr,/AssertionError/,name);assert.doesNotMatch(r.stderr,/SyntaxError|ERR_MODULE_NOT_FOUND/,name);
  console.log('MUTANT_DETECTED '+name);
 }
 console.log('BANK_HISTORY_MUTATION_PASS mutations=3');
} finally {rmSync(root,{recursive:true,force:true});}
