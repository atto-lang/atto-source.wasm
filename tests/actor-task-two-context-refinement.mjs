// Bounded exhaustive refinement of two admitted tasks sharing one physical turn.
// No guest dispatch, allocation or parallel thread claim. All calls serialized.
import assert from 'node:assert/strict';
import {ActorTaskLedger} from '../src/actor-task-lifecycle.mjs';
const operations=['start','register','suspend','physical','wake','cancel','finish','drain','claim','ack','foreign','fatal','retire'];
const fresh=()=>({stage:'ready',n:0,cancel:false,parked:false});
const initial={stopped:false,t:[fresh(),fresh()]};
const busy=s=>s.t.some(t=>['running','suspending','cleaning'].includes(t.stage));
function step(s,i,op){
 const v=structuredClone(s), t=v.t[i];
 if(op==='stop'){v.stopped=true;for(const q of v.t)if(q.stage!=='retired')q.cancel=true;return v;}
 if(t.stage==='retired')return null;
 switch(op){
 case 'start':if(t.stage!=='ready'||t.cancel||s.stopped||busy(s))return null;t.stage='running';break;
 case 'register':if(t.stage!=='running'||t.cancel||s.stopped||t.n!==0)return null;t.n=1;break;
 case 'suspend':if(t.stage!=='running'||t.cancel||s.stopped)return null;t.stage='suspending';t.parked=true;break;
 case 'physical':if(t.stage!=='suspending')return null;t.stage='suspended';break;
 case 'wake':if(t.stage!=='suspended'||t.cancel||s.stopped||busy(s))return null;t.stage='running';break;
 case 'cancel':t.cancel=true;break;
 case 'finish':if(t.stage!=='running')return null;t.stage=t.n?'cleanup-ready':'done';break;
 case 'drain':if(!t.cancel||!['ready','suspended'].includes(t.stage))return null;t.stage=t.n?'cleanup-ready':'done';break;
 case 'claim':if(t.stage!=='cleanup-ready'||busy(s)||s.t.some(q=>q.stage==='quarantined'))return null;t.stage='cleaning';break;
 case 'ack':if(t.stage!=='cleaning')return null;t.n--;t.stage='done';break;
 case 'foreign':return null;
 case 'fatal':if(t.stage!=='cleaning')return null;t.stage='quarantined';v.stopped=true;for(const q of v.t)if(q.stage!=='retired')q.cancel=true;break;
 case 'retire':if(t.stage!=='done')return null;t.stage='retired';break;
 default:throw Error(op);
 }
 return v;
}
function fixture(){
 const l=new ActorTaskLedger({capacity:2}), tokens=[l.admit(),l.admit()], wakes=[], receipts=[];
 return {l,tokens,apply(i,op){
  const t=tokens[i];
  switch(op){
  case 'stop':return l.stop();
  case 'start':return l.startOrResume(t);
  case 'register':return l.commitCleanup(t,0);
  case 'suspend':wakes[i]=l.suspend(t);return;
  case 'physical':return l.confirmSuspendedTurnReturned(t,wakes[i]);
  case 'wake':return l.resumeFromWake(t,wakes[i]);
  case 'cancel':return l.requestCancel(t);
  case 'finish':return l.completeTurn(t);
  case 'drain':return l.cleanupCancelled(t);
  case 'claim':receipts[i]=l.claimCleanup(t);return receipts[i].ordinal;
  case 'ack':return l.confirmCleanupTurnReturned(t,receipts[i]);
  case 'foreign':return l.confirmCleanupTurnReturned(t,receipts[1-i]??{ordinal:0});
  case 'fatal':return l.quarantineCleanupTurn(t,receipts[i]);
  case 'retire':return l.retire(t);
  }
 }};
}
function observe(f,s){
 assert.equal(f.l.stopped,s.stopped);
 assert.equal(f.l.outstanding,s.t.filter(t=>t.stage!=='retired').length);
 assert.equal(f.l.isQuiescent(),s.t.every(t=>t.stage==='retired'));
 for(let i=0;i<2;i++){
  if(s.t[i].stage==='retired'){assert.throws(()=>f.l.stage(f.tokens[i]));continue;}
  assert.equal(f.l.stage(f.tokens[i]),s.t[i].stage);
  assert.equal(f.l.isCancellationRequested(f.tokens[i]),s.t[i].cancel);
 }
 assert.ok(s.t.filter(t=>['running','suspending','cleaning'].includes(t.stage)).length<=1);
}
const q=[{s:initial,trace:[]}], seen=new Set([JSON.stringify(initial)]);
const alphabet=[...operations.flatMap(op=>[[0,op],[1,op]]),[0,'stop']];
let attempts=0,accepted=0,denied=0,foreign=0,blocked=0,quarantines=0;
for(let j=0;j<q.length;j++){
 const {s,trace}=q[j];
 for(const [i,op] of alphabet){
  if(op==='suspend'&&s.t[i].parked)continue;
  if(op==='register'&&s.t[i].n!==0)continue;
  const want=step(s,i,op), f=fixture();
  for(const [a,b] of trace)f.apply(a,b);
  observe(f,s);
  let ok=true,value;try{value=f.apply(i,op);}catch{ok=false;}
  assert.equal(ok,want!==null,JSON.stringify({s,op,i,trace}));
  attempts++;
  if(want===null){denied++;if(op==='foreign'&&s.t[i].stage==='cleaning')foreign++;if(op==='claim'&&s.t[i].stage==='cleanup-ready'&&busy(s))blocked++;observe(f,s);continue;}
  accepted++;if(op==='claim')assert.equal(value,0);if(op==='fatal')quarantines++;
  observe(f,want);
  const key=JSON.stringify(want);if(!seen.has(key)){seen.add(key);q.push({s:want,trace:[...trace,[i,op]]});}
 }
}
assert.ok(seen.size>100&&foreign>0&&blocked>0&&quarantines>0);
console.log('WASM_TWO_TASK_CLEANUP_PASS '+JSON.stringify({states:seen.size,attempts,accepted,denied,foreign,blocked,quarantines}));
