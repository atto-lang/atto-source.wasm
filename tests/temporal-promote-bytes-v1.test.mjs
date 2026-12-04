import test from 'node:test';
import assert from 'node:assert/strict';
import {TemporalControlRef32Table as Heap, make_promotion_source, promotion_source_bytes} from '../src/temporal-control-ref32-v1.mjs';
test('transactional byte promotion preserves source on denials and consumes once',()=>{
  for(let v=0;v<64;v++){
    const h=new Heap(2,32,2), input=new Uint8Array(16).fill(v), source=make_promotion_source(input);
    input.fill(v^255);
    const snapshot=promotion_source_bytes(source);snapshot.fill(0);
    const a=h.promote_bytes(source);
    assert.throws(()=>promotion_source_bytes(source),/E_TEMPORAL_SOURCE/);
    assert.throws(()=>h.promote_bytes(source),/E_TEMPORAL_SOURCE/);
    const peer=h.allocate(16), denied=make_promotion_source(new Uint8Array(16).fill(v^255));
    assert.throws(()=>h.promote_bytes(denied),/E_TEMPORAL_BUDGET/);
    assert.deepEqual(promotion_source_bytes(denied),new Uint8Array(16).fill(v^255));
    h.with_loan(a,'read',r=>{
      for(let j=0;j<16;j++)assert.equal(r.read(j),v);
      h.destroy(peer);
      const b=h.promote_bytes(denied);
      assert.throws(()=>promotion_source_bytes(denied),/E_TEMPORAL_SOURCE/);
      h.with_loan(b,'read',x=>assert.equal(x.read(15),v^255));
      h.stop();assert.equal(r.read(15),v);
      const closed=make_promotion_source(new Uint8Array([v]));
      assert.throws(()=>h.promote_bytes(closed),/E_TEMPORAL_CLOSED/);
      assert.deepEqual(promotion_source_bytes(closed),new Uint8Array([v]));
    });
    assert.deepEqual(h.stats(),{phase:'retired',slots:0,draining:0,bytes:0,loans:0});
  }
  console.log('TEMPORAL_PROMOTE_BYTES_PASS success_retry=64 budget_denials=64 closed_denials=64');
});
test('slot exhaustion, foreign token, zero size, snapshot isolation',()=>{
  const h=new Heap(1,32,1,1), a=h.allocate(1), source=make_promotion_source(new Uint8Array([42]));
  const before=h.stats();
  assert.throws(()=>h.promote_bytes(source),/E_CONTROL_REF32_FULL/);
  assert.deepEqual(h.stats(),before);
  assert.throws(()=>h.promote_bytes({}),/E_TEMPORAL_SOURCE/);
  assert.throws(()=>make_promotion_source(new Uint8Array(0)),/E_TEMPORAL_SOURCE/);
  assert.throws(()=>make_promotion_source([42]),/E_TEMPORAL_SOURCE/);
  h.destroy(a);
  assert.throws(()=>h.promote_bytes(source),/E_CONTROL_REF32_FULL/);
  assert.deepEqual(promotion_source_bytes(source),new Uint8Array([42]));
  const other=new Heap(1,32,1);
  const b=other.promote_bytes(source);
  assert.equal(other.with_loan(b,'read',r=>r.read(0)),42);
  assert.throws(()=>h.promote_bytes(source),/E_TEMPORAL_SOURCE/);
  other.stop();h.stop();
});
