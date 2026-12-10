import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {exports:w}=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(process.argv[2])));
const B=1n<<31n, ends=[-B,-B+1n,-1n,0n,1n,B-2n,B-1n];
let checks=0,total=0n,n=0,state=0x91db0251;
const check=v=>{checks++;assert.ok(v,`check ${checks}`);};
function reset(){w.q31_reset();total=0n;n=0;check(w.q31_finish()===-(1n<<63n)+1n);}
function step(x,y){check(w.q31_step(Number(x),Number(y))===1);total+=x*y;n++;
  const r=((total%B)+B)%B,h=(total-r)/B,f=total/B;
  check(w.q31_high()===h);check(w.q31_low()===r);check(w.q31_count()===n);check(w.q31_finish()===(f< -B?-B:f>=B?B-1n:f));}
for(const x of ends)for(const y of ends){reset();step(x,y);}
function rnd(){state^=state<<13;state^=state>>>17;state^=state<<5;return BigInt(state>>>0)-B;}
for(let mode=0;mode<4;mode++){
  reset();for(let i=0;i<65536;i++){const [x,y]=mode===0?[-B,-B]:mode===1?[-B,B-1n]:mode===2?[-B,i%2?B-1n:-B]:[rnd(),rnd()];step(x,y);}
  const before=[w.q31_high(),w.q31_low(),w.q31_count(),w.q31_finish()];check(w.q31_step(1,1)===0);check(before.every((v,i)=>v===[w.q31_high(),w.q31_low(),w.q31_count(),w.q31_finish()][i]));
}
console.log('Q31_PASS checks='+checks);
