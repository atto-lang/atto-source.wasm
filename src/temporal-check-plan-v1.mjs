// Restricted compiler-host must analysis. No source/MIR integration or authority.
// Input: one immutable affine lease SSA identity, fixed range/type/issuer.
// Each node's successors are NORMAL edges only; guard failure exits.
// Result masks describe facts before each reachable node, null for unreachable.
export const OPS = Object.freeze(['read','write','acquireR','acquireW','release','unknown','suspend','stop','pure']);
const transfer = (m,op) => {
  switch(op) {
    case 'acquireR': return 1;
    case 'acquireW': case 'write': return 3;
    case 'read': return m|1;
    case 'release': case 'unknown': case 'suspend': return 0;
    default: return m;
  }
};
export function temporalCheckPlanV1(nodes) {
  const bad = () => {throw new RangeError('E_TEMPORAL_CFG_INPUT');};
  if (!Array.isArray(nodes) || nodes.length<1 || nodes.length>64) bad();
  const n=nodes.length, graph=[];
  for(let i=0;i<n;i++){
    const v=nodes[i];
    if(!v || !OPS.includes(v.op) || !Array.isArray(v.next) || v.next.length>n) bad();
    const next=[], seen=new Set();
    for(let j=0;j<v.next.length;j++){
      const x=v.next[j];
      if(!Number.isInteger(x)||x<0||x>=n||seen.has(x))bad();
      seen.add(x);next.push(x);
    }
    graph.push({op:v.op,next});
  }
  // Forward meet from the actual entry boundary; unreachable nodes do not
  // contribute facts. Each reachable fact mask can only lose bits after discovery.
  const facts=Array(n).fill(null), queue=[0], queued=new Set([0]);facts[0]=0;
  for(let cursor=0;cursor<queue.length;cursor++){
    const p=queue[cursor];queued.delete(p);
    const out=transfer(facts[p],graph[p].op);
    for(const v of graph[p].next){
      const next=facts[v]===null?out:facts[v]&out;
      if(next!==facts[v]){
        facts[v]=next;
        if(!queued.has(v)){queued.add(v);queue.push(v);}
      }
    }
    if(queue.length>3*n+1)throw Error('E_TEMPORAL_CFG_NONCONVERGENT');
  }
  return Object.freeze(facts.map((m,i)=>Object.freeze({
    facts:m, omit:m!==null&&(graph[i].op==='read'?!!(m&1):graph[i].op==='write'?!!(m&2):false)
  })));
}
