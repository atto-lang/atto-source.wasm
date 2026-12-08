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

test('bounded nested lexical scopes preserve payload and revoke every view',()=>{
  let cases=0,denials=0,stale=0;
  for(const cap of [1,2,3]) for(const same of [false,true])
  for(const outer of ['read','write']) for(const inner of ['read','write'])
  for(const action of ['none','destroy','stop'])
  for(const exit of ['normal','throw','thenable','getter']){
    const h=new Heap(2,8,cap),a=h.allocate(4),b=h.allocate(4);
    const target=same?a:b,marker=new Error('unwind'),views=[];
    const admitted=cap>=2&&(!same||(outer==='read'&&inner==='read'));
    const run=()=>h.with_loan(a,outer,x=>{
      views.push(x);
      if(outer==='write')x.write(0,19);
      const nested=()=>h.with_loan(target,inner,y=>{
        views.push(y);
        if(inner==='write')y.write(0,23);
        if(action==='destroy')h.destroy(target);
        if(action==='stop')h.stop();
        assert.equal(h.stats().loans,2);
        assert.equal(x.read(0),outer==='write'?19:0);
        assert.equal(y.read(0),inner==='write'?23:0);
        if(exit==='throw')throw marker;
        if(exit==='thenable')return {then(){}};
        if(exit==='getter')return {get then(){throw marker;}};
        return 42;
      });
      if(!admitted){
        assert.throws(nested,cap===1?/E_TEMPORAL_LOAN_CAP/:/E_TEMPORAL_CONFLICT/);
        denials++;assert.equal(h.stats().loans,1);
        return 0;
      }
      return nested();
    });
    if(!admitted)assert.equal(run(),0);
    else if(exit==='normal')assert.equal(run(),42);
    else if(exit==='thenable')assert.throws(run,/E_TEMPORAL_ASYNC_SCOPE/);
    else assert.throws(run,e=>e===marker);
    assert.equal(h.stats().loans,0);
    for(const v of views){
      assert.throws(()=>v.read(0),/E_TEMPORAL_AUTHORITY/);
      assert.throws(()=>v.write(0,1),/E_TEMPORAL_AUTHORITY/);stale+=2;
    }
    if(admitted&&action==='stop'){
      assert.deepEqual(h.stats(),{phase:'retired',slots:0,draining:0,bytes:0,loans:0});
    }else{
      assert.equal(h.stats().slots,admitted&&action==='destroy'?1:2);
      assert.equal(h.stats().bytes,admitted&&action==='destroy'?4:8);
      if(!(admitted&&action==='destroy'&&target===a))
        assert.equal(h.with_loan(a,'read',v=>v.read(0)),outer==='write'?19:0);
      h.stop();assert.equal(h.stats().phase,'retired');
    }
    cases++;
  }
  assert.equal(cases,288);assert.equal(denials,168);assert.equal(stale,816);
  console.log('TEMPORAL_UNWIND_MATRIX_PASS cases='+cases+' denials='+denials+' stale='+stale);
});

test('rejected native promises are observed and cannot retain lexical authority',async()=>{
  const {spawnSync}=await import('node:child_process');
  const moduleURL=new URL('../src/temporal-control-ref32-v1.mjs',import.meta.url).href;
  const code=`
    import assert from 'node:assert/strict';
    import vm from 'node:vm';
    import {TemporalControlRef32Table as Heap} from ${JSON.stringify(moduleURL)};
    const h=new Heap(1,8,1), t=h.allocate(1);
    let view, thenCalls=0, later=0;
    assert.throws(()=>h.with_loan(t,'write',v=>{
      view=v; return Promise.reject(new Error('native rejection'));
    }),/E_TEMPORAL_ASYNC_SCOPE/);
    assert.equal(h.stats().loans,0);
    assert.throws(()=>view.read(0),/E_TEMPORAL_AUTHORITY/);
    assert.throws(()=>h.with_loan(t,'read',()=>vm.runInNewContext(
      'Promise.reject(new Error("cross realm"))')),/E_TEMPORAL_ASYNC_SCOPE/);
    assert.throws(()=>h.with_loan(t,'write',async v=>{
      await Promise.resolve();
      later++;
      v.write(0,9); // rejection must be observed; write must not occur
    }),/E_TEMPORAL_ASYNC_SCOPE/);
    const hidden=Promise.reject(new Error('shadowed then'));
    Object.defineProperty(hidden,'then',{value:0});
    assert.throws(()=>h.with_loan(t,'read',()=>hidden),/E_TEMPORAL_ASYNC_SCOPE/);
    assert.throws(()=>h.with_loan(t,'read',()=>({then(){thenCalls++;}})),/E_TEMPORAL_ASYNC_SCOPE/);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(later,1);assert.equal(thenCalls,0);
    assert.equal(h.with_loan(t,'read',v=>v.read(0)),0);
    assert.equal(h.stats().loans,0);h.stop();
    assert.equal(h.stats().phase,'retired');
    console.log('NATIVE_PROMISE_LEXICAL_REJECTION_PASS');
  `;
  const run=spawnSync(process.execPath,['--unhandled-rejections=strict','--input-type=module','-e',code],{encoding:'utf8',timeout:10000});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/NATIVE_PROMISE_LEXICAL_REJECTION_PASS/);
});
