import {ProxyReceiptGateV1} from '../src/proxy-receipt-gate-v1.mjs';
import assert from 'node:assert/strict';
// Shared candidate trusted-host receipt relation, not a transport/guest proof.
const stages=['dispatched','admitted','started','processed'];
const outcomes=['pending','rejected','failed','indeterminate'];
const events=['admitted','started','processed','durable_inbox','durable_result','rejected','failed','indeterminate','invalid_event'];
const admit=['10000101','11010011','11110011','11111000'];
const id=Object.freeze({protocol_major:1,tenant:11n,caller_incarnation:12n,target_actor:13n,target_incarnation:14n,association_generation:15n,placement_epoch:16n,message_id:17n,attempt:18n});
const keys=Object.keys(id);
const variants=[id,...keys.map(k=>({...id,[k]:k==='protocol_major'?2:id[k]+1n})),null,{...id,attempt:0n}];
const start=[0,0,false,false],key=s=>JSON.stringify(s);
function relation(s,e,match){
  const [p,o,i,d]=s;
  if(!match||o!==0||e>=8||admit[p][e]!=='1')return [false,s];
  return [true,[e<3?Math.max(p,e+1):p,e>=5?e-4:o,i||e===3,d||e===4]];
}
function observe(g){return [stages.indexOf(g.stage),outcomes.indexOf(g.outcome),g.durable_inbox,g.durable_result]}
function check(g,s,e,incoming,match){
  const [ok,next]=relation(s,e,match);
  assert.equal(g.apply_verified(incoming,events[e]),ok,'receipt admission');
  assert.deepEqual(observe(g),next,'receipt state');
  assert.equal(g.destination_admitted,next[0]>=1);
  return [ok,next];
}
function construct(path){const g=new ProxyReceiptGateV1(id);let s=start;for(const e of path){const [ok,n]=check(g,s,e,id,true);assert.ok(ok);s=n;}return g;}
const paths=new Map([[key(start),[]]]),work=[start];
for(let j=0;j<work.length;j++){
  const s=work[j],path=paths.get(key(s));
  for(let e=0;e<8;e++){
    const [,n]=check(construct(path),s,e,id,true);
    if(!paths.has(key(n))){paths.set(key(n),[...path,e]);work.push(n)}
  }
}
let edges=0,accepted=0,denied=0;
for(const s of work)for(let e=0;e<9;e++)for(const incoming of variants){
  const [ok]=check(construct(paths.get(key(s))),s,e,incoming,incoming===id);
  edges++;accepted+=Number(ok);denied+=Number(incoming!==id);
}
const perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
let triples=0,serializations=0,transitions=0;
for(const initial of work)for(let a=0;a<18;a++)for(let b=0;b<18;b++)for(let c=0;c<18;c++){
  const ops=[a,b,c];triples++;
  for(const perm of perms){
    const g=construct(paths.get(key(initial)));let s=initial;
    for(const j of perm){const op=ops[j];[,s]=check(g,s,op%9,op<9?id:null,op<9);transitions++}
    serializations++;
  }
}
let invalidExpected=0;
for(const k of keys){assert.throws(()=>new ProxyReceiptGateV1({...id,[k]:k==='protocol_major'?0:0n}),/E_PROXY_IDENTITY/);invalidExpected++;}
const limit=9223372036854775807n,high=Object.fromEntries(keys.map(k=>[k,k==='protocol_major'?1:limit]));
assert.ok(new ProxyReceiptGateV1(high).apply_verified(high,'admitted'));
let invoked=0;const getter={...id};Object.defineProperty(getter,'tenant',{get(){invoked++;return 11n}});
assert.equal(new ProxyReceiptGateV1(id).apply_verified(getter,'admitted'),false);assert.equal(invoked,0);
assert.deepEqual([work.length,edges,accepted,denied,triples,serializations,transitions,invalidExpected],[19,2052,45,1881,110808,664848,1994544,9]);
console.log('JS_HOST_PROXY_RECEIPT_REFERENCE_PASS states=19 edges=2052 accepted=45 identity_denied=1881 triples=110808 serializations=664848 transitions=1994544 invalid_expected=9');
