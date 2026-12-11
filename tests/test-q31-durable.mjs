import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn,spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DurableQ31 } from './q31-durable-reference.mjs';
const B=1n<<31n, split=v=>{const r=((v%B)+B)%B;return [(v-r)/B,r];};
const input=[[1n,2n],[-3n,4n],[-B,-B],[B-1n,-B]];
const sum=(s,n)=>input.slice(Number(s),Number(s+n)).reduce((v,[x,y])=>v+x*y,0n);
const child=fileURLToPath(import.meta.url);
if(process.argv[2]==='--child'){
  const [path,op,phase,s='0',n='2']=process.argv.slice(3);
  const d=new DurableQ31(path,kind=>{if(kind===op&&phase==='before')process.exit(79);});
  const start=BigInt(s),size=BigInt(n);
  const ok=op==='install'?d.install(2n,input):d.add(1n,start,size,...split(sum(start,size)));
  if(phase==='after'){assert.ok(ok);process.exit(79);}
  d.close();console.log(ok?'accepted':'denied');process.exit(0);
}
function temp(fn){const dir=mkdtempSync(join(tmpdir(),'q31-durable-'));try{return fn(join(dir,'q31.db'));}finally{rmSync(dir,{recursive:true,force:true});}}
function verify(d,epoch,seen,total){
  const s=d.snapshot();assert.equal(s.epoch,epoch);assert.equal(s.limit_n,4n);assert.equal(s.count_n,BigInt(seen.size));
  assert.deepEqual([s.high,s.low],split(total));const actual=new Set();let subtotal=0n;
  for(const p of s.intervals){for(let i=p.start;i<p.start+p.n;i++){assert.ok(!actual.has(i));actual.add(i);}subtotal+=p.high*B+p.low;}
  assert.deepEqual(actual,seen);assert.equal(subtotal,total);
  const q=total/B;assert.equal(s.finished,seen.size===4?(q< -B?-B:q>=B?B-1n:q):null);
}
const intervals=[];for(let s=0n;s<4n;s++)for(let n=1n;n<=4n-s;n++)intervals.push([s,n]);
let histories=0,checks=0,overlapDenials=0,wrongDenials=0;
const d=new DurableQ31(':memory:');let epoch=0n;
for(const a of intervals)for(const b of intervals)for(const c of intervals){
  ++epoch;assert.ok(d.install(epoch,input));const seen=new Set();let total=0n;
  for(const [s,n] of [a,b,c]){
    const v=sum(s,n),prior=d.snapshot();assert.equal(d.add(epoch,s,n,...split(v+1n)),false);assert.deepEqual(d.snapshot(),prior);++wrongDenials;
    const ids=Array.from({length:Number(n)},(_,i)=>s+BigInt(i));const ok=ids.every(i=>!seen.has(i));
    assert.equal(d.add(epoch,s,n,...split(v)),ok);if(ok){ids.forEach(i=>seen.add(i));total+=v;}else{assert.deepEqual(d.snapshot(),prior);++overlapDenials;}
    verify(d,epoch,seen,total);++checks;
  }
  for(let i=0n;i<4n;i++)if(!seen.has(i)){const v=sum(i,1n);assert.ok(d.add(epoch,i,1n,...split(v)));seen.add(i);total+=v;}
  verify(d,epoch,seen,total);++checks;++histories;
}
d.close();
// Signed endpoint and full count, plus replay and epoch ceiling.
const large=new DurableQ31(':memory:');assert.ok(large.install((1n<<63n)-1n,Array.from({length:65536},()=>[-B,-B])));
assert.ok(large.add((1n<<63n)-1n,0n,65536n,65536n*B,0n));assert.equal(large.snapshot().finished,B-1n);
assert.equal(large.install(1n<<63n,[[1n,1n]]),false);large.close();
// Crash an owned fixture process before or after an actual SQLite commit.
let crashCases=0;
for(const op of ['install','add'])for(const phase of ['before','after'])for(let k=0;k<3;k++)temp(path=>{
  let p=new DurableQ31(path);assert.ok(p.install(1n,input));
  if(op==='install')assert.ok(p.add(1n,0n,4n,...split(sum(0n,4n))));
  const prior=p.snapshot();p.close();
  const childResult=spawnSync(process.execPath,['--no-warnings',child,'--child',path,op,phase],{timeout:10000});assert.equal(childResult.status,79,String(childResult.stderr));
  p=new DurableQ31(path);const actual=p.snapshot();
  if(phase==='before')assert.deepEqual(actual,prior);
  else if(op==='install')verify(p,2n,new Set(),0n);
  else verify(p,1n,new Set([0n,1n]),sum(0n,2n));
  p.close();const raw=new DatabaseSync(path,{readOnly:true});assert.equal(raw.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(),[]);raw.close();++crashCases;
});
// A thrown fault inside the transaction rolls back both the interval and total.
temp(path=>{let p=new DurableQ31(path,op=>{if(op==='add')throw Error('fixture abort');});assert.ok(p.install(1n,input));const prior=p.snapshot();assert.throws(()=>p.add(1n,0n,2n,...split(sum(0n,2n))),/fixture abort/);assert.deepEqual(p.snapshot(),prior);p.close();});
// Multiple independent SQLite connections compete in distinct child processes.
const run=(path,s)=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['--no-warnings',child,'--child',path,'add','race',String(s),'2']);let out='',err='';p.stdout.on('data',v=>out+=v);p.stderr.on('data',v=>err+=v);p.on('error',reject);p.on('close',code=>code===0?resolve(out.trim()):reject(Error(err||String(code))));});
let races=0,admitted=0,denied=0;
for(let k=0;k<8;k++){
  const dir=mkdtempSync(join(tmpdir(),'q31-race-')),path=join(dir,'q31.db');
  try{let p=new DurableQ31(path);assert.ok(p.install(1n,input));p.close();
    const results=await Promise.all([run(path,0),run(path,0),run(path,2),run(path,2)]);
    assert.equal(results.filter(x=>x==='accepted').length,2);assert.equal(results.filter(x=>x==='denied').length,2);
    p=new DurableQ31(path);verify(p,1n,new Set([0n,1n,2n,3n]),sum(0n,4n));p.close();++races;admitted+=2;denied+=2;
  }finally{rmSync(dir,{recursive:true,force:true});}
}
console.log(JSON.stringify({histories,checks,overlapDenials,wrongDenials,crashCases,rollbackControls:1,races,admitted,denied,fullCount:65536}));
