import test from 'node:test';
import assert from 'node:assert/strict';
import {Admission,GuestCooperationBudget} from '../src/guest-cooperation-budget.mjs';
test('20k weighted admission transitions match independent arithmetic',()=>{
  const b=new GuestCooperationBudget(10_000_000);
  let seed=0x12345678,total=0,dispatch=0;
  for(let i=0;i<20000;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const w=(seed&127)+1;
    let actual=b.admitOperation(w);
    if(dispatch+w>512){
      assert.equal(actual,Admission.DispatchFull);
      assert.equal(b.remainingFuel,10_000_000-total);
      b.beginDispatch();dispatch=0;actual=b.admitOperation(w);
    }
    assert.equal(actual,Math.floor((total+w)/128)!==Math.floor(total/128)?Admission.Poll:Admission.Continue);
    total+=w;dispatch+=w;assert.equal(b.remainingFuel,10_000_000-total);
  }
});
test('malformed inputs, exhaustion and failure atomicity',()=>{
  const b=new GuestCooperationBudget(129);
  assert.equal(b.admitOperation(127),Admission.Continue);
  for(const w of [-1,0,129,NaN,Infinity,1.5,'1',1n,{},Number.MAX_SAFE_INTEGER]){
    assert.throws(()=>b.admitOperation(w),RangeError);
    assert.equal(b.remainingFuel,2);
  }
  assert.throws(()=>b.admitOperation(3),/fuel exhausted/);
  b.beginDispatch();assert.equal(b.admitOperation(2),Admission.Poll);
  assert.equal(b.remainingFuel,0);assert.throws(()=>b.admitOperation(1),/fuel exhausted/);
});
