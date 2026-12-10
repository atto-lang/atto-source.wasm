import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const [mode,file]=process.argv.slice(2);
const B=1n<<31n, max=65536n, bad=-(1n<<63n)+1n;
let total=0n,n=0n,seed=0x91db0251, rows=[], expected=[];
const clip=x=>x< -B?-B:x>=B?B-1n:x;
function step(h,r,c){
  let ok=0n;
  if(c===-2n){total=n=0n;ok=1n;}
  else {const t=h*B+r;
    if(c>=0n&&c<=max&&r>=0n&&r<B&&t>=-c*(B-1n)*B&&t<=c*B*B&&n+c<=max){total+=t;n+=c;ok=1n;}
  }
  const low=((total%B)+B)%B;
  rows.push([h,r,c]);expected.push([ok,(total-low)/B,low,n,n?clip(total/B):bad]);
}
const reset=()=>step(0n,0n,-2n);
function part(c,t){const r=((t%B)+B)%B;step((t-r)/B,r,c);}
function next(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return BigInt(seed>>>0);}
// Fractional carry and cancellation, upper/lower extrema, count overflow and invalid limbs.
reset();part(1n,B-1n);part(1n,1n);part(1n,-B-1n);
reset();part(max,B*B*max);part(1n,1n);part(0n,0n);
reset();part(max,-(B-1n)*B*max);part(1n,-1n);
for(const h of [-9223372036854775808n,-B,-1n,0n,1n,B,9223372036854775807n])
for(const r of [-1n,0n,1n,B-1n,B,9223372036854775807n])
for(const c of [-1n,0n,1n,max,max+1n]){reset();step(h,r,c);}
// All 6 permutations of three partitions, varying full-width signed inputs and counts.
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
for(let i=0;i<2048;i++){
  const a=next()%32769n,b=next()%(max-a+1n),c=next()%(max-a-b+1n);
  const parts=[a,b,c].map(k=>{const x=next()-B,y=next()-B;return [k,k*x*y];});
  for(const order of orders){reset();for(const j of order)part(...parts[j]);part(max-n,0n);part(1n,1n);}
}
if(mode==='wasm'){
  const {exports:w}=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file)));
  for(let i=0;i<rows.length;i++){const [h,r,c]=rows[i];let ok;
    if(c===-2n){w.reset();ok=1n;}else ok=BigInt(w.combine(h,r,c));
    assert.deepEqual([ok,w.get_high(),w.get_low(),w.get_count(),w.finish()],expected[i],`row ${i}`);
  }
}else if(mode==='native'){
  const p=spawnSync(file,[],{input:rows.map(x=>x.join(' ')).join('\n')+'\n',encoding:'utf8',maxBuffer:32*1024*1024,timeout:20000});
  assert.equal(p.status,0,p.stderr||String(p.error));
  const observed=p.stdout.trim().split('\n');assert.equal(observed.length,rows.length);
  for(let i=0;i<rows.length;i++)assert.deepEqual(observed[i].split(' ').map(BigInt),expected[i],`row ${i}`);
}else throw Error('invalid mode');
console.log(`Q31_COMBINE_PASS rows=${rows.length} field_checks=${rows.length*5}`);
