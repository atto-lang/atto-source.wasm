import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const mode=process.argv[3];
assert.ok(['--rank-trace','--reuse-trace'].includes(mode));
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]),{});
const {rank_generate:generate,rank_check:check,rank_reuse:reuse}=instance.exports;
const dags=[];
let candidates=0,valid=0;
for(let mask=0;mask<65536;mask++){
  const ranks=generate(mask);
  if(ranks<0){if(mode==='--rank-trace')console.log(`${mask}\tREJECT`);continue;}
  dags.push({mask,ranks});
  if(mode==='--rank-trace'){
    let bits='';
    for(let code=0;code<256;code++){const ok=check(mask,code);assert.ok(ok===0||ok===1);bits+=ok;valid+=ok;candidates++;}
    const text=Array.from({length:4},(_,i)=>(ranks>>(2*i))&3).join('');
    console.log(`${mask}\t${text}\t${bits}`);
  }
}
assert.equal(dags.length,543);
if(mode==='--rank-trace')assert.deepEqual([candidates,valid],[139008,7108]);
if(mode==='--reuse-trace'){
  let pairs=0,reused=0,added=0;
  for(const a of dags)for(const b of dags){
    const result=reuse(a.mask,b.mask,a.ranks);
    assert.equal(result>=0,check(b.mask,a.ranks)===1);
    if(result>=0){reused++;added+=result;}
    console.log(`${a.mask}\t${b.mask}\t${Number(result>=0)}\t${result}`);pairs++;
  }
  assert.deepEqual([pairs,reused,added],[294849,21857,15888]);
}
assert.equal(generate(65536),-1);
assert.equal(generate(1),-1);
assert.equal(check(0,256),0);
assert.equal(check(65536,0),0);
assert.equal(reuse(2,0,0),-1);
assert.equal(reuse(0,1,0),-1);
assert.equal(reuse(0,2,0),-1);
assert.equal(reuse(2,0,1),0);
