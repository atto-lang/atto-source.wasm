import test from 'node:test';
import assert from 'node:assert/strict';
import {TemporalControlRef32Table as Heap} from '../src/temporal-control-ref32-v1.mjs';
test('normal, thrown, rejected async and throwing then getter all revoke views',()=>{
  for(const kind of ['normal','throw','thenable','getter']){
    const h=new Heap(2,16,2), t=h.allocate(4), marker=new Error('body'), views=[];
    const run=()=>h.with_loan(t,'write',v=>{
      views.push(v);v.write(0,42);
      if(kind==='throw')throw marker;
      if(kind==='thenable')return {then(){}};
      if(kind==='getter')return {get then(){throw marker;}};
      return 7;
    });
    if(kind==='normal')assert.equal(run(),7);
    else if(kind==='thenable')assert.throws(run,/E_TEMPORAL_ASYNC_SCOPE/);
    else assert.throws(run,e=>e===marker);
    assert.equal(h.stats().loans,0);
    assert.throws(()=>views[0].read(0),/E_TEMPORAL_AUTHORITY/);
    assert.throws(()=>views[0].write(0,0),/E_TEMPORAL_AUTHORITY/);
    assert.equal(h.with_loan(t,'read',v=>v.read(0)),42);h.stop();
    assert.equal(h.stats().phase,'retired');
  }
});
test('partial acquisition, nested scopes, STOP and throw drain actual slab',()=>{
  let cases=0;
  for(let i=0;i<128;i++){
    const h=new Heap(2,16,2), a=h.allocate(4), b=h.allocate(4), error=new Error('unwind');
    assert.throws(()=>h.with_loan(a,'write',x=>{
      x.write(0,i);
      assert.throws(()=>h.with_loan(a,'read',()=>assert.fail('conflict')),/E_TEMPORAL_CONFLICT/);
      assert.equal(h.stats().loans,1);
      h.with_loan(b,'read',y=>{
        assert.equal(y.read(0),0);h.stop();
        assert.equal(h.stats().loans,2);assert.equal(x.read(0),i);
        throw error;
      });
    }),e=>e===error);
    assert.deepEqual(h.stats(),{phase:'retired',slots:0,draining:0,bytes:0,loans:0});cases++;
  }
  console.log('TEMPORAL_LEXICAL_CLEANUP_PASS nested_stop_throw='+cases);
});
test('queued callback cannot reuse escaped lexical view',async()=>{
  const h=new Heap(1,8,1),t=h.allocate(1);
  let pending;
  h.with_loan(t,'write',v=>{pending=Promise.resolve().then(()=>assert.throws(()=>v.write(0,1),/E_TEMPORAL_AUTHORITY/));});
  await pending;assert.equal(h.stats().loans,0);h.stop();
});
