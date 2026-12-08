import test from 'node:test';
import assert from 'node:assert/strict';
import {temporalIdentityPlanV2 as plan} from '../src/temporal-identity-plan-v2.mjs';
const e=(to,kind='normal')=>({to,kind});
const n=(op,id,...edges)=>({op,id,edges});
test('identity, cleanup, exceptional edges, loops and malformed inputs',()=>{
  const a=plan(2,[n('acquireW',0,e(1)),n('acquireR',1,e(2)),n('release',0,e(3)),n('read',1,e(4)),n('write',0)]);
  assert.equal(a[3].omit,true);assert.equal(a[4].omit,false);
  const b=plan(2,[n('acquireW',0,e(1),e(2,'exception')),n('read',0,e(3)),n('pure',undefined,e(3)),n('write',0)]);
  assert.equal(b[1].omit,true);assert.equal(b[3].omit,false);
  const c=plan(2,[n('acquireW',0,e(1)),n('read',0,e(2),e(2,'exception')),n('read',0,e(1))]);
  // The exceptional edge kills authority at node 2. A successful checked read
  // at node 2 re-establishes read authority on its normal back-edge to node 1.
  assert.equal(c[1].omit,true);assert.equal(c[2].omit,false);
  // A pure back-edge after an exception cannot establish fresh authority.
  const forgotten=plan(2,[n('acquireW',0,e(1)),n('read',0,e(2),e(2,'exception')),n('pure',undefined,e(1))]);
  assert.equal(forgotten[1].omit,false);assert.equal(forgotten[2].facts,0);
  // Checked read re-establishes only read, never write authority.
  const noWrite=plan(2,[n('acquireW',0,e(1)),n('write',0,e(2),e(2,'exception')),n('read',0,e(1))]);
  assert.equal(noWrite[1].omit,false);assert.equal(noWrite[2].omit,false);
  const d=plan(8,[n('acquireW',7,e(1)),n('read',7),n('write',7)]);
  assert.equal(d[1].facts,49152);assert.equal(d[1].omit,true);assert.equal(d[2].facts,null);
  for(const [count,graph] of [[0,[n('pure')]], [9,[n('pure')]], [2,[]],[2,Array(1)],[2,[n('read',2)]],[2,[n('unknown',0)]],[2,[n('read',0,e(2))]],[2,[n('read',0,e(0,'bogus'))]],[2,[n('read',0,e(0),e(0))]]])assert.throws(()=>plan(count,graph),/E_TEMPORAL_CFG_V2_INPUT/);
});
test('exhaustive two-node mixed normal/exception edges and two identities',()=>{
  const ops=['pure','unknown','suspend','stop',...['read','write','acquireR','acquireW','release'].flatMap(op=>[op+'0',op+'1'])];
  let graphs=0,states=0,checks=0,omitted=0,retained=0,exceptionEdges=0;
  for(let bits=0;bits<256;bits++){
    const edges=Array.from({length:2},(_,i)=>[0,1].flatMap(j=>['normal','exception'].flatMap((kind,k)=>bits&(1<<(4*i+2*j+k))?[e(j,kind)]:[])));
    for(const a of ops)for(const b of ops){
      const labels=[a,b],nodes=labels.map((s,i)=>/\d$/.test(s)?n(s.slice(0,-1),Number(s.at(-1)),...edges[i]):n(s,undefined,...edges[i]));
      const decisions=plan(2,nodes);graphs++;
      // All nine initial capability pairs; independently model each lane as
      // none/read/write, and exceptional transitions as arbitrary pairs.
      const q=Array.from({length:9},(_,i)=>i),seen=new Set(q);
      for(let k=0;k<q.length;k++){
        const v=Math.floor(q[k]/9),state=q[k]%9,loans=[state%3,Math.floor(state/3)],{op,id}=nodes[v];states++;
        if(op==='read'||op==='write'){
          checks++;if(decisions[v].omit){omitted++;assert.ok(op==='read'?loans[id]>0:loans[id]===2);}else retained++;
        }
        let normal=[state];
        if(op==='read'&&loans[id]===0||op==='write'&&loans[id]!==2)normal=[];
        if(op==='acquireR'||op==='acquireW'){
          if(loans[id]!==0)normal=[];else normal=[state+(op==='acquireR'?1:2)*3**id];
        }
        if(op==='release')normal=[state-loans[id]*3**id];
        if(op==='unknown'||op==='suspend')normal=Array.from({length:9},(_,i)=>i);
        for(const edge of edges[v]){
          if(edge.kind==='exception')exceptionEdges++;
          for(const s of edge.kind==='exception'?Array.from({length:9},(_,i)=>i):normal){
            const z=edge.to*9+s;if(!seen.has(z)){seen.add(z);q.push(z);}
          }
        }
      }
    }
  }
  assert.deepEqual({graphs,states,checks,omitted,retained,exceptionEdges},{graphs:50176,states:768384,checks:218880,omitted:1344,retained:217536,exceptionEdges:779328});
  console.log('TEMPORAL_IDENTITY_V2_PASS '+JSON.stringify({graphs,states,checks,omitted,retained,exceptionEdges}));
});
