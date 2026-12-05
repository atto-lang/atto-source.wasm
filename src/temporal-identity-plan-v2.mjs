// Compiler-host proof planning, not an executable authority or source API.
// Inputs MUST be produced by a typed verifier: dense immutable affine loan
// identities, each fixed issuer/object/type/range; no rebinding or hidden
// revocation. Distinct loans have independent release rights even if objects
// alias. Unknown effects, suspension, cancellation and exceptional edges
// erase every fact. STOP is preserving ONLY under the admitted drain contract.
const LOCAL=new Set(['read','write','acquireR','acquireW','release']);
const GLOBAL=new Set(['pure','unknown','suspend','stop']);
export function temporalIdentityPlanV2(identityCount,nodes) {
  const bad=()=>{throw new RangeError('E_TEMPORAL_CFG_V2_INPUT');};
  if(!Number.isInteger(identityCount)||identityCount<1||identityCount>8||
     !Array.isArray(nodes)||nodes.length<1||nodes.length>64)bad();
  const n=nodes.length, graph=[];
  for(let i=0;i<n;i++){
    const v=nodes[i];if(!v||!Array.isArray(v.edges)||v.edges.length>2*n)bad();
    if(LOCAL.has(v.op)){
      if(!Number.isInteger(v.id)||v.id<0||v.id>=identityCount)bad();
    }else if(!GLOBAL.has(v.op)||v.id!==undefined)bad();
    const edges=[],seen=new Set();
    for(let j=0;j<v.edges.length;j++){
      const e=v.edges[j];
      if(!e||!Number.isInteger(e.to)||e.to<0||e.to>=n||
        (e.kind!=='normal'&&e.kind!=='exception'))bad();
      const key=2*e.to+(e.kind==='exception'?1:0);
      if(seen.has(key))bad();seen.add(key);edges.push({to:e.to,kind:e.kind});
    }
    graph.push({op:v.op,id:v.id,edges});
  }
  const transfer=(m,v)=>{
    if(v.op==='unknown'||v.op==='suspend')return 0;
    if(GLOBAL.has(v.op))return m;
    const shift=2*v.id,mask=3<<shift,old=(m>>>shift)&3;
    const next=v.op==='release'?0:v.op==='acquireR'?1:
      v.op==='read'?old|1:3;
    return (m&~mask)|(next<<shift);
  };
  const facts=Array(n).fill(null),queue=[0],queued=new Set([0]);facts[0]=0;
  for(let cursor=0;cursor<queue.length;cursor++){
    const p=queue[cursor];queued.delete(p);
    const normal=transfer(facts[p],graph[p]);
    for(const e of graph[p].edges){
      const v=e.to,out=e.kind==='exception'?0:normal;
      const next=facts[v]===null?out:facts[v]&out;
      if(next!==facts[v]){
        facts[v]=next;
        if(!queued.has(v)){queued.add(v);queue.push(v);}
      }
    }
    if(queue.length>(2*identityCount+1)*n+1)throw Error('E_TEMPORAL_CFG_V2_NONCONVERGENT');
  }
  return Object.freeze(facts.map((m,i)=>{
    const {op,id}=graph[i],need=op==='read'?1:op==='write'?2:0;
    return Object.freeze({facts:m,omit:m!==null&&need!==0&&!!(m&(need<<(2*id)))});
  }));
}
