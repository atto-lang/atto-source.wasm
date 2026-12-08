import {test} from 'node:test';
import assert from 'node:assert/strict';
import {instantiateSharedReturnV1 as solve} from '../src/shared-return-lifetime-v1.mjs';
test('independent finite assignment oracle',()=>{
  const pairs=[[0,1],[0,2],[1,0],[1,2],[2,0],[2,1]],bit=(v,i)=>Boolean(v&(1<<i));
  let cases=0,accepted=0,infeasible=0,unproven=0,coincident=0;
  for(let g=0;g<64;g++){
    const edges=pairs.filter((_,i)=>g&(1<<i));
    const candidates=Array.from({length:8},(_,i)=>i).filter(v=>edges.every(([a,b])=>!bit(v,b)||bit(v,a)));
    for(let a=0;a<3;a++)for(let b=0;b<3;b++)for(let result=0;result<3;result++){
      const inputs=[a,b];
      for(const origins of [[0],[1],[0,1]]){
        const universal=origins.every(i=>candidates.every(v=>!bit(v,result)||bit(v,inputs[i])));
        for(const points of [1,2]){
          const range=1<<points,lowers=points===1?range:1;
          for(let u=0;u<range;u++)for(let w=0;w<range;w++)for(let uses=0;uses<range;uses++)
          for(let r=0;r<lowers;r++)for(let s=0;s<lowers;s++){
            const lo=[BigInt(r),BigInt(s)],up=[BigInt(u),BigInt(w)];
            const got=solve(points,3,inputs,result,origins,edges,lo,up,BigInt(uses));cases++;
            if(!universal){
              unproven++;if(u===w&&r===s)coincident++;
              assert.deepEqual(got,{status:'UNPROVEN_ORIGIN',regions:[],originSlots:0n});continue;
            }
            const expected=[0n,0n,0n];let possible=true;
            for(let p=0;p<points;p++){
              const m=1n<<BigInt(p);
              const legal=candidates.filter(v=> (!(BigInt(uses)&m)||bit(v,result)) &&
                inputs.every((b,i)=>(!(lo[i]&m)||bit(v,b))&&(!bit(v,b)||Boolean(up[i]&m))));
              if(!legal.length){possible=false;break;}
              for(let i=0;i<3;i++)if(legal.every(v=>bit(v,i)))expected[i]|=m;
            }
            if(possible){accepted++;assert.deepEqual(got,{status:'ACCEPTED',regions:expected,originSlots:origins.reduce((m,i)=>m|(1n<<BigInt(i)),0n)});}
            else {infeasible++;assert.deepEqual(got,{status:'INFEASIBLE',regions:[],originSlots:0n});}
          }
        }
      }
    }
  }
  assert.deepEqual([cases,accepted,infeasible,unproven,coincident],[497664,139320,215496,142848,35712]);
  console.log('shared-return cases='+cases+' accepted='+accepted+' infeasible='+infeasible+' unproven='+unproven+' coincident-mask-denials='+coincident);
});
test('bit 63, immutable outputs, malformed precedence and sparse inputs',()=>{
  const high=1n<<63n;
  const r=solve(64,2,[0],1,[0],[[0,1]],[high],[high],high);
  assert.deepEqual(r,{status:'ACCEPTED',regions:[high,high],originSlots:1n});
  assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.regions));
  for(const origins of [[0,0],[1,1],[],Array(1)])assert.throws(()=>solve(1,2,[1,1],0,origins,[],[0n,0n],[1n,1n],0n),RangeError);
  assert.throws(()=>solve(1,1,Array(1),0,[0],[],[0n],[1n],0n),RangeError);
  assert.throws(()=>solve(1,1,[0],0,[0],[Array(2)],[0n],[1n],0n),RangeError);
});

test('full-width 64-origin chain, dense bounds and admission limits',()=>{
  const slots=Array.from({length:64},(_,i)=>i), zero=slots.map(()=>0n), full=(1n<<64n)-1n;
  const allowed=slots.map(()=>full), chain=slots.slice(0,63).map(i=>[i,i+1]);
  const good=uses=>({status:'ACCEPTED',regions:slots.map(()=>uses),originSlots:full});
  const deny=status=>({status,regions:[],originSlots:0n});
  let cases=0;
  for(const p of slots){
    const use=1n<<BigInt(p);
    for(const edges of [chain,[...chain].reverse()]){
      assert.deepEqual(solve(64,64,slots,63,slots,edges,zero,allowed,use),good(use));cases++;
    }
    assert.deepEqual(solve(64,64,slots,63,slots,chain.filter((_,i)=>i!==31),zero,allowed,use),deny('UNPROVEN_ORIGIN'));cases++;
    const restricted=[...allowed];restricted[0]=full^use;
    assert.deepEqual(solve(64,64,slots,63,slots,chain,zero,restricted,use),deny('INFEASIBLE'));cases++;
  }
  const dense=slots.flatMap(a=>slots.map(b=>[a,b]));
  assert.equal(dense.length,4096);
  assert.deepEqual(solve(64,64,slots,63,slots,dense,zero,allowed,full),good(full));cases++;
  assert.throws(()=>solve(64,64,slots,63,slots,[...dense,[0,0]],zero,allowed,full),/E_LIFETIME_REGION_INPUT/);cases++;
  assert.throws(()=>solve(64,64,slots,63,[...slots.slice(0,63),0],chain,zero,allowed,full),/E_LIFETIME_REGION_INPUT/);cases++;
  assert.equal(cases,259);
  console.log('SHARED_RETURN_FULL_WIDTH_PASS cases=259 accepted=129 unproven=64 infeasible=64 malformed=2');
});
