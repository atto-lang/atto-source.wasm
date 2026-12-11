import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const [mode,file]=process.argv.slice(2), B=1n<<31n, BAD=-(1n<<63n)+1n;
let epoch=0n,limit=0n,total=0n,marks=new Set(),rows=[],expected=[];
function step(op,e,s,n,h,r){
  let ok=false;
  if(op===0n){if(e>epoch&&n>=1n&&n<=65536n&&(!epoch||BigInt(marks.size)===limit)){epoch=e;limit=n;total=0n;marks=new Set();ok=true;}}
  else if(op===1n){const v=h*B+r;
    if(epoch&&e===epoch&&s>=0n&&n>=1n&&s+n<=limit&&r>=0n&&r<B&&v>=-n*(B-1n)*B&&v<=n*B*B){
      let disjoint=true;for(let i=s;i<s+n;i++)if(marks.has(i)){disjoint=false;break;}
      if(disjoint){for(let i=s;i<s+n;i++)marks.add(i);total+=v;ok=true;}
    }
  }else ok=marks.has(s);
  const low=((total%B)+B)%B, f=total/B, count=BigInt(marks.size);
  rows.push([op,e,s,n,h,r]);expected.push([BigInt(ok),epoch,limit,count,(total-low)/B,low,epoch&&count===limit?(f< -B?-B:f>=B?B-1n:f):BAD]);
}
const start=n=>step(0n,epoch+1n,0n,n,0n,0n);
function add(s,n,v=0n,e=epoch){const r=((v%B)+B)%B;step(1n,e,s,n,(v-r)/B,r);}
const probe=s=>step(2n,0n,s,0n,0n,0n);
// Mutant witness: repeated interval can otherwise satisfy count with gaps.
start(6n);add(0n,2n,B-1n);add(0n,2n,1n);add(2n,4n,1n);
const intervals=[];for(let s=0n;s<6n;s++)for(let n=1n;n<=6n-s;n++)intervals.push([s,n]);
for(const a of intervals)for(const b of intervals)for(const c of intervals){
  start(6n);for(const [s,n] of [a,b,c])add(s,n,s-n);
  for(let i=0n;i<6n;i++)probe(i);
  for(let i=0n;i<6n;i++)if(!marks.has(i))add(i,1n,1n);
}
start(65536n);add(0n,32768n,32768n*B*B);add(32767n,2n);add(32768n,32768n,-32768n*(B-1n)*B);
for(const i of [-1n,0n,63n,64n,32767n,32768n,65535n,65536n])probe(i);
const previous=epoch;start(4n);add(0n,1n,1n,previous);add(0n,1n,-1n);step(0n,epoch+1n,0n,4n,0n,0n);
for(const [s,n,h,r] of [[-1n,1n,0n,0n],[4n,1n,0n,0n],[0n,0n,0n,0n],[1n,9223372036854775807n,0n,0n],[1n,1n,B,1n],[1n,1n,0n,B],[1n,1n,0n,-1n],[1n,1n,-9223372036854775808n,0n]])step(1n,epoch,s,n,h,r);
add(1n,3n,1n);step(0n,epoch,0n,4n,0n,0n);
if(mode==='wasm'){
  const {exports:w}=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file)));
  for(let i=0;i<rows.length;i++){const [op,e,s,n,h,r]=rows[i];const ok=op===0n?w.begin(e,n):op===1n?w.add(e,s,n,h,r):w.covered(s);assert.deepEqual([BigInt(ok),w.get_epoch(),w.get_limit(),w.get_count(),w.get_high(),w.get_low(),w.finish()],expected[i],`row ${i}`);}
}else if(mode==='native'){
  const p=spawnSync(file,[],{input:rows.map(x=>x.join(' ')).join('\n')+'\n',encoding:'utf8',maxBuffer:64*1024*1024,timeout:20000});assert.equal(p.status,0,p.stderr||String(p.error));const observed=p.stdout.trim().split('\n');assert.equal(observed.length,rows.length);for(let i=0;i<rows.length;i++)assert.deepEqual(observed[i].split(' ').map(BigInt),expected[i],`row ${i}`);
}else throw Error('invalid mode');
console.log(`Q31_COVERAGE_PASS histories=9261 rows=${rows.length} field_checks=${rows.length*7}`);
