// Actual host ledger regression: physical retirement, not logical completion, refunds admission.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ActorTaskLedger} from '../src/actor-task-lifecycle.mjs';

test('capacity-one cycles reject all previous task, wake and cleanup capabilities', () => {
  const l=new ActorTaskLedger({capacity:1}), previous=[];
  for(let epoch=0;epoch<1024;epoch++){
    const t=l.admit();
    assert.throws(()=>l.admit(), /quota/);
    l.startOrResume(t); l.commitCleanup(t,0);
    const wake=l.suspend(t);
    assert.throws(()=>l.admit(), /quota/);
    assert.throws(()=>l.retire(t), /quiescence/);
    l.confirmSuspendedTurnReturned(t,wake);
    if(previous.length){
      const p=previous.at(-1);
      assert.notEqual(t,p.t); assert.notEqual(wake,p.wake);
      assert.throws(()=>l.startOrResume(p.t), /stale/);
      assert.throws(()=>l.resumeFromWake(t,p.wake), /WAKE ticket/);
    }
    l.resumeFromWake(t,wake); l.completeTurn(t);
    assert.throws(()=>l.admit(), /quota/);
    const r=l.claimCleanup(t);
    if(previous.length) assert.throws(()=>l.confirmCleanupTurnReturned(t,previous.at(-1).r), /receipt/);
    l.confirmCleanupTurnReturned(t,r);
    assert.equal(l.stage(t),'done'); assert.throws(()=>l.admit(), /quota/);
    l.retire(t); assert.equal(l.outstanding,0);
    assert.throws(()=>l.retire(t), /stale/);
    previous.push({t,wake,r});
  }
  const current=l.admit(); l.startOrResume(current); l.commitCleanup(current,0);
  const wake=l.suspend(current); l.confirmSuspendedTurnReturned(current,wake);
  for(const p of previous){
    assert.throws(()=>l.resumeFromWake(current,p.wake), /WAKE ticket/);
    assert.throws(()=>l.requestCancel(p.t), /stale/);
  }
  l.resumeFromWake(current,wake); l.completeTurn(current);
  const receipt=l.claimCleanup(current);
  for(const p of previous) assert.throws(()=>l.confirmCleanupTurnReturned(current,p.r), /receipt/);
  l.confirmCleanupTurnReturned(current,receipt); l.retire(current);
  assert.equal(l.isQuiescent(),true);
});

test('quarantine and stopped domains never refund into fresh admission', () => {
  for(const capacity of [1,2,8,64]){
    const l=new ActorTaskLedger({capacity});
    const tasks=Array.from({length:capacity},()=>l.admit());
    l.startOrResume(tasks[0]); l.commitCleanup(tasks[0],0); l.completeTurn(tasks[0]);
    const r=l.claimCleanup(tasks[0]); l.quarantineCleanupTurn(tasks[0],r);
    for(const t of tasks.slice(1)){l.cleanupCancelled(t);l.retire(t);}
    assert.equal(l.outstanding,1);
    assert.throws(()=>l.retire(tasks[0]), /quiescence/);
    assert.throws(()=>l.admit(), /stopped/);
    assert.equal(l.isQuiescent(),false);
  }
});
