// Actual trusted host ledger; finite tree/order corpus, not guest or scheduler proof.
import {ActorTaskLedger} from '../src/actor-task-lifecycle.mjs';
import assert from 'node:assert/strict';
const perms=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
let cases=0,receipts=0,denied=0,retires=0,foreign=0,replay=0;
for(const parent of [[-1,-1,-1],[-1,0,0],[-1,0,1]])
for(const cleanup of perms)for(const retirement of perms)for(const stopped of [false,true]){
  const l=new ActorTaskLedger({capacity:3}),t=[];
  // Admit children only during their parent's authenticated running turn.
  for(let i=0;i<3;i++){
    if(parent[i]<0)t[i]=l.admit();
    l.startOrResume(t[i]);
    for(let j=i+1;j<3;j++)if(parent[j]===i)t[j]=l.admit(t[i]);
    l.commitCleanup(t[i],0);l.commitCleanup(t[i],1);
    l.completeTurn(t[i]);
  }
  assert.equal(l.outstanding,3);
  assert.throws(()=>l.admit(),/quota/);
  if(stopped){l.stop();for(const x of t)assert.ok(l.isCancellationRequested(x));}
  const live=new Set([0,1,2]);
  for(const i of cleanup){
    for(const ord of [1,0]){
      const r=l.claimCleanup(t[i]);assert.equal(r.ordinal,ord);
      assert.throws(()=>l.retire(t[i]),/quiescence/);
      for(const j of live)if(j!==i){
        assert.throws(()=>l.confirmCleanupTurnReturned(t[j],r),/receipt/);
        foreign++;
      }
      assert.throws(()=>l.confirmCleanupTurnReturned(t[i],{ordinal:ord}),/receipt/);
      l.confirmCleanupTurnReturned(t[i],r);receipts++;
      assert.throws(()=>l.confirmCleanupTurnReturned(t[i],r),/receipt/);replay++;
      assert.equal(l.outstanding,live.size);
    }
    assert.equal(l.stage(t[i]),'done');
  }
  function attempt(i){
    if([...live].some(j=>parent[j]===i)){
      assert.throws(()=>l.retire(t[i]),/nested task/);denied++;return false;
    }
    l.retire(t[i]);live.delete(i);retires++;
    assert.equal(l.outstanding,live.size);
    assert.equal(l.isQuiescent(),live.size===0);
    assert.throws(()=>l.retire(t[i]),/stale/);
    return true;
  }
  for(const i of retirement)attempt(i);
  // Independent tree rank: each leaf removal lowers live-node count by one.
  // Fair leaf-removal progress is assumed, not supplied by the ledger.
  while(live.size){
    const i=[...live].find(i=>![...live].some(j=>parent[j]===i));
    assert.notEqual(i,undefined);const before=live.size;
    assert.ok(attempt(i));assert.equal(live.size,before-1);
  }
  assert.ok(l.isQuiescent());cases++;
}
assert.deepEqual([cases,receipts,denied,retires,foreign,replay],[216,1296,144,648,2592,1296]);
console.log(`TASK_TREE_DRAIN_PASS cases=${cases} cleanup_receipts=${receipts} premature_parent_denials=${denied} retires=${retires} foreign_denials=${foreign} replay_denials=${replay}`);
