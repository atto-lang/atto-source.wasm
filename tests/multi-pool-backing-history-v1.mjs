import assert from 'node:assert/strict';
import {createScopedBackingBank} from '../src/multi-pool-scoped-backing-v1.mjs';
const caps=[4,3],slots=2,rounds=2048,episodes=32;
function run(mode){
 let operations=0,admitted=0,denied=0,released=0,stale=0,closed=0,checkedBytes=0;
 for(let episode=0;episode<episodes;episode++){
  let seed=(0x9e3779b9^(episode+1))>>>0;
  function random(n){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)%n;}
  const bank=createScopedBackingBank(caps,slots,mode),foreign=createScopedBackingBank(caps,slots,mode);
  const other=foreign.reserve([1,1]);assert(other);
  const all=[],live=new Map();let shut=false;
  function used(){let u=[0,0];for(const entry of live.values())for(let p=0;p<2;p++)u[p]+=entry[p]?.length??0;return u;}
  function check(){
   assert.deepEqual(bank.snapshot(),used().map(BigInt));
   assert.equal(bank.isDrained(),live.size===0);
   for(const [token,entry] of live)for(let p=0;p<2;p++)for(let i=0;i<(entry[p]?.length??0);i++){
    assert.equal(bank.read(token,p,i),entry[p][i],'model byte mismatch');checkedBytes++;
   }
  }
  function token(){const keys=[...live.keys()];if(keys.length&&random(2)===0)return keys[random(keys.length)];return all.length?all[random(all.length)]:other;}
  for(let step=0;step<rounds;step++){
   const op=random(7),p=random(3)-1,i=random(7)-1,v=random(256);
   if(step===rounds-64){bank.close();shut=true;closed++;}
   if(op<=2){
    const req=Array.from({length:2},(_,j)=>{let n=random(caps[j]+3);return n===0?null:n-1;});
    let u=used();
    const ok=!shut&&live.size<slots&&req.some(x=>x!==null)&&req.every((x,j)=>(x??0)+u[j]<=caps[j]);
    let t=bank.reserve(req);assert.equal(t!==null,ok,'admission mismatch');
    if(ok){assert(!all.includes(t));all.push(t);live.set(t,req.map(n=>n===null?null:new Array(n).fill(0)));admitted++;}
    else denied++;
   }else if(op===3){
    let t=token(),ok=live.has(t);assert.equal(bank.release(t),ok);
    if(ok){live.delete(t);released++;}else stale++;
   }else if(op===4||op===5){
    let t=token(),entry=live.get(t),valid=entry!==undefined&&p>=0&&p<2&&i>=0&&i<(entry[p]?.length??0);
    if(valid){
     if(op===4){bank.write(t,p,i,v);entry[p][i]=v;}else assert.equal(bank.read(t,p,i),entry[p][i]);
    }else{
     assert.throws(()=>op===4?bank.write(t,p,i,v):bank.read(t,p,i),RangeError);
     stale++;
    }
   }else if(op===6){
    // Bias toward current leases so a later smaller/larger reuse encounters dirty tails.
    const t=[...live.keys()][random(Math.max(1,live.size))];
    if(t!==undefined){let entry=live.get(t);for(let j=0;j<2;j++)for(let k=0;k<(entry[j]?.length??0);k++){bank.write(t,j,k,255);entry[j][k]=255;}}
    assert.equal(bank.release(other),false);
   }
   operations++;check();
  }
  bank.close();
  for(const t of [...live.keys()]){assert(bank.release(t));live.delete(t);check();}
  assert(bank.isDrained());assert.equal(bank.reserve([0,0]),null);assert(foreign.release(other));
 }
 assert.equal(operations,episodes*rounds);assert.equal(closed,episodes);
 assert(admitted>1000&&denied>1000&&released>1000&&stale>1000&&checkedBytes>10000);
 return {mode,operations,admitted,denied,released,stale,closed,checkedBytes};
}
for(const mode of ['array-buffer','linear-memory'])console.log(JSON.stringify(run(mode)));
