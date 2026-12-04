import test from 'node:test';
import assert from 'node:assert/strict';
import {OPS,temporalCheckPlanV1 as plan} from '../src/temporal-check-plan-v1.mjs';
const node=(op,...next)=>({op,next});
test('entry, loop, diamond, suspension, STOP, release and read-only controls',()=>{
  assert.deepEqual(plan([node('read',0)]),[{facts:0,omit:false}]);
  const a=plan([node('acquireW',1,2),node('release',3),node('pure',3),node('read')]);assert.equal(a[3].omit,false);
  const b=plan([node('acquireR',1),node('stop',2),node('read',3),node('write',4),node('read')]);
  assert.equal(b[2].omit,true);assert.equal(b[3].omit,false);assert.equal(b[4].omit,true);
  const c=plan([node('acquireW',1),node('suspend',2),node('write'),node('read')]);
  assert.equal(c[2].omit,false);assert.equal(c[3].facts,null);assert.equal(c[3].omit,false);
  for(const bad of [[],Array(2),[node('bad')],[node('pure',1)],[node('pure',0,0)],[{op:'pure',next:Array(1)}],Array.from({length:65},()=>node('pure'))])assert.throws(()=>plan(bad),/E_TEMPORAL_CFG_INPUT/);
});
test('all 3-node graphs and operation triples against independent concrete normal-path exploration',()=>{
  let graphs=0,states=0,checks=0,omitted=0,retained=0;
  for(let bits=0;bits<512;bits++){
    const edges=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>j).filter(j=>bits&(1<<(i*3+j))));
    for(const a of OPS)for(const b of OPS)for(const c of OPS){
      const labels=[a,b,c], result=plan(labels.map((op,i)=>({op,next:edges[i]})));
      graphs++;
      // States (node,open,loan): open 0/1; loan 0/1/2. Initial authority unknown.
      const q=[3,4,5];let seen=(1<<3)|(1<<4)|(1<<5);
      for(let i=0;i<q.length;i++){
        const code=q[i],v=Math.floor(code/6),open=Math.floor(code%6/3),loan=code%3,op=labels[v];
        states++;
        if(op==='read'||op==='write'){
          checks++;if(result[v].omit){omitted++;assert.ok(op==='read'?loan!==0:loan===2);}else retained++;
        }
        let next=[];
        switch(op){
          case 'read':if(loan!==0)next=[open*3+loan];break;
          case 'write':if(loan===2)next=[open*3+loan];break;
          case 'acquireR':case 'acquireW':if(open&&loan===0)next=[3+(op==='acquireR'?1:2)];break;
          case 'release':next=[open*3];break;
          case 'unknown':case 'suspend':next=[open*3+loan,open*3,0];break;
          case 'stop':next=[loan];break;
          default:next=[open*3+loan];
        }
        for(const state of next)for(const target of edges[v]){
          const x=target*6+state;if(!(seen&(1<<x))){seen|=1<<x;q.push(x);}
        }
      }
    }
  }
  assert.deepEqual({graphs,states,checks,omitted,retained},{graphs:373248,states:2513496,checks:505248,omitted:36608,retained:468640});
  console.log('TEMPORAL_CFG_PASS graphs='+graphs+' states='+states+' checks='+checks+' omitted='+omitted+' retained='+retained);
});
