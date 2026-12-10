import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const [mode,file]=process.argv.slice(2),B=1n<<31n,BAD=-(1n<<63n)+1n;
let epoch=0n,limit=0n,values=[],sealed=false,seen=new Set(),total=0n;
const rows=[],expected=[];let rejectedValues=0;
const split=v=>{const r=((v%B)+B)%B;return [(v-r)/B,r];};
function run(op,e,i,n,h,r){
  let ok=false;
  if(op===0n){if(e>epoch&&n>=1n&&n<=65536n&&(!epoch||BigInt(seen.size)===limit)){epoch=e;limit=n;values=[];sealed=false;seen=new Set();total=0n;ok=true;}}
  else if(op===1n){if(e===epoch&&e!==0n&&!sealed&&i===BigInt(values.length)&&i<limit&&h>=-B&&h<B&&r>=-B&&r<B){values.push(h*r);ok=true;}}
  else if(op===2n){if(e===epoch&&e!==0n&&!sealed&&BigInt(values.length)===limit){sealed=true;ok=true;}}
  else if(op===3n){if(sealed&&e===epoch&&i>=0n&&n>=1n&&i+n<=limit){
    let exact=0n,disjoint=true;for(let j=i;j<i+n;j++){exact+=values[Number(j)];if(seen.has(j))disjoint=false;}
    const [eh,er]=split(exact);
    if(disjoint&&h===eh&&r===er){for(let j=i;j<i+n;j++)seen.add(j);total+=exact;ok=true;}
    else if(disjoint)rejectedValues++;
  }}else ok=seen.has(i);
  const [hi,lo]=split(total),q=total/B;
  rows.push([op,e,i,n,h,r]);expected.push([BigInt(ok),epoch,limit,BigInt(values.length),BigInt(sealed),BigInt(seen.size),hi,lo,sealed&&BigInt(seen.size)===limit?(q< -B?-B:q>=B?B-1n:q):BAD]);
}
const begin=n=>run(0n,epoch+1n,0n,n,0n,0n);
const put=(i,x,y,e=epoch)=>run(1n,e,i,0n,x,y);
const seal=(e=epoch)=>run(2n,e,0n,0n,0n,0n);
function add(i,n,delta=0n,e=epoch){let v=0n;for(let j=i;j<i+n&&j<BigInt(values.length);j++)if(j>=0n)v+=values[Number(j)];const [h,r]=split(v+delta);run(3n,e,i,n,h,r);}
// In-range forged subtotal before legitimate acceptance: mutant must fail here.
begin(2n);put(0n,1n,1n);put(1n,-1n,1n);seal();add(0n,1n,1n);add(0n,1n);add(1n,1n);
const ends=[-B,-B+1n,-1n,0n,1n,B-2n,B-1n];
for(const x of ends)for(const y of ends){
  const old=epoch;begin(3n);put(0n,x,y,old);put(1n,x,y);seal();put(0n,x,y);put(0n,0n,0n);put(1n,-1n,1n);put(2n,1n,1n);seal(old);seal();put(3n,1n,1n);add(0n,1n,1n);add(0n,1n,-1n);add(1n,2n);add(1n,1n);add(0n,1n,0n,old);add(0n,1n);
}
const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
let state=0x91db0251;function next(){state^=state<<13;state^=state>>>17;state^=state<<5;return BigInt(state>>>0)-B;}
for(let trial=0;trial<256;trial++){
  const input=Array.from({length:6},()=>[next(),next()]);
  for(const order of orders){begin(6n);for(let j=0;j<6;j++)put(BigInt(j),...input[j]);seal();for(const j of order){add(BigInt(j*2),2n,1n);add(BigInt(j*2),2n);add(BigInt(j*2),2n);}for(let j=0n;j<6n;j++)run(4n,epoch,j,0n,0n,0n);}
}
begin(65536n);for(let i=0n;i<65536n;i++)put(i,-B,i%2n?B-1n:-B);seal();add(32768n,32768n);add(0n,32768n,1n);add(0n,32768n);add(0n,65536n);run(0n,epoch,0n,1n,0n,0n);
if(mode==='wasm'){
 const {exports:w}=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file)));
 for(const fn of ['begin','add','finish','main','bound_put'])assert.equal(Object.hasOwn(w,fn),fn==='bound_put');
 for(let k=0;k<rows.length;k++){const [op,e,i,n,h,r]=rows[k];const ok=op===0n?w.bound_begin(e,n):op===1n?w.bound_put(e,i,h,r):op===2n?w.bound_seal(e):op===3n?w.bound_add(e,i,n,h,r):w.covered(i);assert.deepEqual([BigInt(ok),w.get_epoch(),w.get_limit(),w.bound_loaded(),BigInt(w.bound_sealed()),w.get_count(),w.get_high(),w.get_low(),w.bound_finish()],expected[k],`row ${k}`);}
}else if(mode==='native'){
 const p=spawnSync(file,[],{input:rows.map(x=>x.join(' ')).join('\n')+'\n',encoding:'utf8',maxBuffer:64*1024*1024,timeout:25000});assert.equal(p.status,0,p.stderr||String(p.error));const observed=p.stdout.trim().split('\n');assert.equal(observed.length,rows.length);for(let k=0;k<rows.length;k++)assert.deepEqual(observed[k].split(' ').map(BigInt),expected[k],`row ${k}`);
}else throw Error('invalid mode');
console.log(`Q31_BOUND_PASS rows=${rows.length} field_checks=${rows.length*9} wrong_value_rejections=${rejectedValues}`);
