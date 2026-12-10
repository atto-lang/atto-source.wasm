import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]),{});
const {simulate,get_result:get}=instance.exports;
let cases=0;
for(let rep=0;rep<16;rep++)for(let n=1;n<=8;n++)for(let fail=0;fail<=n;fail++)for(let mode=0;mode<5;mode++){
  const debt=rep%2?13:0;
  assert.equal(simulate(n,fail,mode,debt),0);
  const fields=Array.from({length:7},(_,i)=>get(i));
  const order=Array.from({length:fields[3]},(_,i)=>get(7+i)).join('');
  console.log([rep,n,fail,mode,...fields,order].join('\t'));cases++;
}
assert.equal(cases,3520);
for(const args of [[0,0,0,0],[9,0,0,0],[1,2,0,0],[1,0,5,0],[1,0,0,14]])assert.equal(simulate(...args),-1);
assert.equal(get(16),-1);
