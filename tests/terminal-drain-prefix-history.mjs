// Match the native byte-domain and prefix-language contract, not process exit.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]));
const {actor_terminal_drain_step:step,actor_terminal_drain_refundable:refund}=instance.exports;
const next=[[1,-1,-1,-1,-1,-1],[-1,2,5,-1,-1,-1],[-1,-1,-1,3,-1,-1],[-1,-1,-1,-1,4,5],[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]];
let admitted=0;
for(let p=0;p<6;p++)for(let e=0;e<256;e++){
 const got=step(p,e),want=next[p][e]??-1;
 assert.equal(got,want); assert.equal(refund(got<0?p:got),Number((got<0?p:got)===4)); admitted+=Number(got>=0);
}
assert.equal(admitted,6);
const words=[[0,1,3,4],[0,1,3,5],[0,2]],domain=[0,1,2,3,4,5,255];
let histories=0,steps=0,terminal=0,refunds=0;
for(let length=0;length<=7;length++)for(let n=0;n<7**length;n++){
 let p=0,code=n,accepted=[];
 for(let i=0;i<length;i++){
  const e=domain[code%7];code=Math.floor(code/7);
  const admit=words.some(w=>accepted.length<w.length&&w[accepted.length]===e&&accepted.every((v,j)=>v===w[j]));
  const got=step(p,e);assert.equal(got>=0,admit);if(admit){accepted.push(e);p=got;}
  const want=(accepted.length===2&&accepted[1]===2)||(accepted.length===4&&accepted[3]===5)?5:accepted.length;
  assert.equal(p,want);assert.equal(refund(p),Number(want===4));steps++;
 }
 histories++;terminal+=Number(p===4||p===5);refunds+=refund(p);
}
assert.deepEqual([histories,steps,terminal,refunds],[960800,6565468,208149,7422]);
console.log(`PASS bounded histories histories=${histories} steps=${steps} terminal=${terminal} refunds=${refunds}`);
console.log('PASS terminal drain: 1536 state/event pairs; 1500 out-of-domain pairs; 6 accepted transitions');
