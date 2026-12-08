import test from 'node:test';
import assert from 'node:assert/strict';
import {TemporalControlRef32Table as T} from '../src/temporal-control-ref32-v1.mjs';

const state = (phase,slots,draining,bytes,loans) => ({phase,slots,draining,bytes,loans});
test('foreign equal-bit, cloned, stale and duplicate authority is rejected without mutation',()=>{
  const a=new T(1,4,2,2), b=new T(1,4,2,2);
  const x=a.allocate(2), y=b.allocate(2);
  assert.equal(x.word,y.word);
  for(const bad of [y,structuredClone(x),{word:x.word},x.word,null])
    assert.throws(()=>a.acquire(bad,'read'),/AUTHORITY/);
  const w=a.acquire(x,'write'), wb=b.acquire(y,'write');
  a.write(w,0,42); b.write(wb,0,99);
  for(const bad of [wb,structuredClone(w),{},null]){
    assert.throws(()=>a.read(bad,0),/AUTHORITY/);
    assert.throws(()=>a.release(bad),/AUTHORITY/);
  }
  assert.equal(a.read(w,0),42); assert.equal(b.read(wb,0),99);
  a.release(w); assert.throws(()=>a.release(w),/AUTHORITY/);
  a.destroy(x); const next=a.allocate(2);
  assert.notEqual(next.word,x.word);
  assert.throws(()=>a.destroy(x),/AUTHORITY/);
  const nw=a.acquire(next,'read'); assert.equal(a.read(nw,0),0);
  a.release(nw); a.destroy(next);
  assert.throws(()=>a.allocate(1),/FULL/);
  a.stop(); b.release(wb); b.stop();
  const c=new T(1,4,2,2), z=c.allocate(2);
  assert.equal(z.word,x.word); assert.throws(()=>c.acquire(x,'read'),/AUTHORITY/);
});
test('STOP drains independent readers and reclaims unpinned siblings',()=>{
  const t=new T(2,8,2), x=t.allocate(4), y=t.allocate(4);
  assert.throws(()=>t.allocate(1),/BUDGET/);
  const w=t.acquire(x,'write'); t.write(w,3,87);
  assert.throws(()=>t.acquire(x,'read'),/CONFLICT/);
  for(const bad of [-1,4,1.5,Number.MAX_SAFE_INTEGER,Infinity,NaN])
    assert.throws(()=>t.read(w,bad),/BOUNDS/);
  assert.throws(()=>t.write(w,0,256),/BYTE/);
  t.release(w);
  const r0=t.acquire(x,'read'),r1=t.acquire(x,'read');
  assert.throws(()=>t.write(r0,0,1),/READ_ONLY/);
  assert.throws(()=>t.acquire(y,'read'),/LOAN_CAP/);
  t.stop(); t.stop();
  assert.deepEqual(t.stats(),state('draining',1,1,4,2));
  assert.throws(()=>t.allocate(1),/CLOSED/);
  assert.throws(()=>t.acquire(x,'read'),/CLOSED/);
  assert.equal(t.read(r0,3),87); assert.equal(t.read(r1,3),87);
  t.release(r0); assert.deepEqual(t.stats(),state('draining',1,1,4,1));
  assert.equal(t.read(r1,3),87); t.release(r1);
  assert.deepEqual(t.stats(),state('retired',0,0,0,0));
  assert.throws(()=>t.release(r1),/AUTHORITY/);
});
test('destroy preserves a pinned object and denies new acquisition, then returns byte budget',()=>{
  const t=new T(2,3,3), x=t.allocate(3), w=t.acquire(x,'write');
  t.write(w,0,9); t.destroy(x);
  assert.throws(()=>t.acquire(x,'read'),/DRAINING/);
  assert.throws(()=>t.destroy(x),/DRAINING/);
  assert.throws(()=>t.allocate(1),/BUDGET/);
  t.write(w,1,10); assert.equal(t.read(w,0),9);
  t.release(w); assert.deepEqual(t.stats(),state('open',0,0,0,0));
  const y=t.allocate(3), r=t.acquire(y,'read');
  assert.equal(t.read(r,0),0); assert.equal(t.read(r,1),0);
  t.release(r); t.stop(); assert.deepEqual(t.stats(),state('retired',0,0,0,0));
});
test('deterministic state-machine differential: 128 seeds × 80 transitions',()=>{
  let checks=0, accepts=0, rejects=0;
  for(let seed=1;seed<=128;seed++){
    let rng=seed, open=true, gen=0, obj=null, current=null;
    const handles=[], leases=[], t=new T(1,1,2,3);
    const rand=n=>{rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng%n};
    const settle=()=>{if(obj?.drain&&!leases.some(l=>l.live)){obj=null;current=null}};
    const attempt=(expected,fn)=>{
      let result, success=true;
      try{result=fn()}catch(e){if(!(e instanceof RangeError))throw e;success=false}
      assert.equal(success,expected,'seed '+seed+' step '+checks);
      if(success)accepts++;else rejects++;
      return result;
    };
    for(let i=0;i<80;i++){
      const op=i<60?rand(8):rand(9), active=leases.filter(l=>l.live);
      const h=rand(3)===0?handles[rand(Math.max(1,handles.length))]:current;
      const l=rand(3)===0?leases[rand(Math.max(1,leases.length))]:active[rand(Math.max(1,active.length))];
      if(op===0){
        const ok=open&&!obj&&gen<3, ticket=attempt(ok,()=>t.allocate(1));
        if(ok){gen++;obj={drain:false,byte:0};current=ticket;handles.push(ticket)}
      }else if(op===1||op===2){
        const mode=op===1?'read':'write';
        const ok=Boolean(open&&obj&&!obj.drain&&h===current&&active.length<2&&
          !active.some(a=>a.mode==='write')&&(mode==='read'||active.length===0));
        const ticket=attempt(ok,()=>t.acquire(h,mode));
        if(ok)leases.push({ticket,mode,live:true});
      }else if(op===3){
        const ok=Boolean(l?.live);attempt(ok,()=>t.release(l?.ticket));
        if(ok){l.live=false;settle()}
      }else if(op===4){
        const ok=Boolean(l?.live), value=attempt(ok,()=>t.read(l?.ticket,0));
        if(ok)assert.equal(value,obj.byte);
      }else if(op===5){
        const ok=Boolean(l?.live&&l.mode==='write'),byte=rand(256);
        attempt(ok,()=>t.write(l?.ticket,0,byte));if(ok)obj.byte=byte;
      }else if(op===6){
        const ok=Boolean(open&&obj&&!obj.drain&&h===current);
        attempt(ok,()=>t.destroy(h));if(ok){obj.drain=true;settle()}
      }else if(op===7){attempt(false,()=>t.release({}));}
      else{t.stop();open=false;if(obj)obj.drain=true;settle()}
      assert.deepEqual(t.stats(),state(open?'open':obj?'draining':'retired',obj?1:0,obj?.drain?1:0,obj?1:0,leases.filter(a=>a.live).length));
      checks++;
    }
    for(const l of leases)if(l.live)t.release(l.ticket);
    t.stop();assert.deepEqual(t.stats(),state('retired',0,0,0,0));
  }
  assert.equal(checks,10240);assert.ok(accepts>0&&rejects>0);
  console.log('TEMPORAL_DIFFERENTIAL_PASS checks='+checks+' accepted='+accepts+' rejected='+rejects);
});

// A denied allocation must not even construct a backing buffer. This test
// temporarily instruments the trusted host intrinsic, restoring it synchronously.
test('slot capacity and generation exhaustion deny before backing allocation',()=>{
  const original=globalThis.Uint8Array;
  let constructions=0;
  globalThis.Uint8Array=new Proxy(original,{construct(target,args,newTarget){
    constructions++;
    return Reflect.construct(target,args,newTarget);
  }});
  try {
    const t=new T(1,8,2,2), first=t.allocate(1);
    assert.equal(constructions,1);
    const before=t.stats();
    for(let i=0;i<128;i++)assert.throws(()=>t.allocate(1),/FULL/);
    assert.equal(constructions,1);
    assert.deepEqual(t.stats(),before);
    const w=t.acquire(first,'write');t.write(w,0,77);t.destroy(first);
    assert.throws(()=>t.allocate(1),/FULL/);
    assert.equal(t.read(w,0),77);assert.equal(constructions,1);
    t.release(w);
    const fresh=t.allocate(1);
    assert.equal(constructions,2);
    const r=t.acquire(fresh,'read');assert.equal(t.read(r,0),0);t.release(r);
    t.destroy(fresh);
    for(let i=0;i<128;i++)assert.throws(()=>t.allocate(1),/FULL/);
    assert.equal(constructions,2);
    assert.deepEqual(t.stats(),state('open',0,0,0,0));
    t.stop();
    assert.throws(()=>t.allocate(1),/CLOSED/);assert.equal(constructions,2);
    console.log('TEMPORAL_PREFLIGHT_PASS denied_before_allocation=258 backing_constructions=2');
  } finally { globalThis.Uint8Array=original; }
});

// Backing allocation failure must not consume a ticket generation, slot,
// or byte charge. Inspect real allocated buffers only in this synchronous
// test hook; the runtime itself never exposes its backing.
test('injected backing allocation failure preserves authority and retry order',()=>{
  const Original=globalThis.Uint8Array;
  let armed=false, failures=0, cases=0, stale=0, scrubbed=0, buffers=[];
  const marker=new RangeError('injected backing allocation failure');
  globalThis.Uint8Array=new Proxy(Original,{construct(target,args,newTarget){
    if(armed){armed=false;failures++;throw marker;}
    const b=Reflect.construct(target,args,newTarget);buffers.push(b);return b;
  }});
  try{
    for(const capacity of [2,3,4]) for(const extent of [1,4,7])
    for(const mode of ['read','write']) for(const recycled of [false,true]){
      buffers=[];
      const h=new T(capacity,32,4,3), clean=new T(capacity,32,4,3);
      const x=h.allocate(extent), cx=clean.allocate(extent);
      h.with_loan(x,'write',v=>v.write(0,91));
      clean.with_loan(cx,'write',v=>v.write(0,91));
      if(recycled){const t=h.allocate(1), ct=clean.allocate(1);h.destroy(t);clean.destroy(ct);}
      const pin=h.acquire(x,mode), before=h.stats();
      for(let i=0;i<4;i++){
        const count=buffers.length;armed=true;
        assert.throws(()=>h.allocate(extent),e=>e===marker);
        assert.equal(armed,false);assert.equal(buffers.length,count);
        assert.deepEqual(h.stats(),before);
        assert.equal(h.read(pin,0),91);
      }
      const fresh=h.allocate(extent), cfresh=clean.allocate(extent);
      assert.equal(fresh.word,cfresh.word,'failed allocation consumed generation or FIFO slot');
      assert.deepEqual(h.stats(),{...clean.stats(),loans:1});
      h.with_loan(fresh,'read',v=>assert.equal(v.read(0),0));
      h.with_loan(fresh,'write',v=>v.write(0,173));
      h.stop();assert.equal(h.stats().loans,1);
      assert.equal(h.stats().bytes,extent);assert.equal(h.read(pin,0),91);
      assert.throws(()=>h.acquire(fresh,'read'),/CLOSED/);stale++;
      h.release(pin);
      assert.deepEqual(h.stats(),state('retired',0,0,0,0));
      assert.throws(()=>h.read(pin,0),/AUTHORITY/);stale++;
      clean.stop();
      for(const b of buffers){assert.ok(b.every(x=>x===0),'retired bytes not scrubbed');scrubbed++;}
      cases++;
    }
    assert.equal(cases,36);assert.equal(failures,144);assert.equal(stale,72);
    assert.equal(scrubbed,180);
    console.log('TEMPORAL_ALLOCATION_ROLLBACK_PASS cases='+cases+' failures='+failures+' stale='+stale+' scrubbed='+scrubbed);
  }finally{globalThis.Uint8Array=Original;}
});
