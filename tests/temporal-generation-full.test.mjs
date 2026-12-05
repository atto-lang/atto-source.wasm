import test from 'node:test';
import assert from 'node:assert/strict';
import {TemporalControlRef32Table as Heap, make_promotion_source, promotion_source_bytes} from '../src/temporal-control-ref32-v1.mjs';
import {decode_control_ref32_v1, CONTROL_REF32_GENERATION_LIMIT} from '../src/control-ref32-v1.mjs';

test('full-width generation quarantine, retained sibling and transactional promotion',()=>{
  const limit=CONTROL_REF32_GENERATION_LIMIT;
  assert.equal(limit,4095);
  let cycles=0, stale=0, foreign=0, denied=0;
  for(const terminalMode of ['read','write']){
    const h=new Heap(2,8,3), peer=new Heap(1,4,1);
    let t=h.allocate(4); const sibling=h.allocate(4), alien=peer.allocate(4);
    assert.equal(t.word,alien.word);
    const siblingPin=h.acquire(sibling,'write'); h.write(siblingPin,0,91);
    let prior=null;
    for(let g=1;g<=limit;g++){
      assert.deepEqual(decode_control_ref32_v1(t.word),{slot_index:0,generation:g});
      const current=t;
      h.with_loan(current,'write',v=>v.write(0,g%256));
      assert.throws(()=>peer.acquire(current,'read'),/AUTHORITY/);foreign++;
      if(prior!==null){assert.throws(()=>h.acquire(prior,'read'),/AUTHORITY/);stale++;}
      if(g===limit){
        const pin=h.acquire(current,terminalMode);
        h.destroy(current);
        assert.equal(h.read(pin,0),g%256);
        assert.deepEqual(h.stats(),{phase:'open',slots:2,draining:1,bytes:8,loans:2});
        h.release(pin);
      }else h.destroy(current);
      assert.throws(()=>h.acquire(current,'read'),/AUTHORITY/);stale++;
      prior=current;
      if(g<limit)t=h.allocate(4);
      cycles++;
    }
    const source=make_promotion_source(new Uint8Array([7,8,9,10]));
    const before=h.stats();
    for(let n=0;n<32;n++){
      assert.throws(()=>h.promote_bytes(source),/FULL/);
      assert.deepEqual(h.stats(),before);
      assert.deepEqual([...promotion_source_bytes(source)],[7,8,9,10]);
      assert.equal(h.read(siblingPin,0),91);denied++;
    }
    h.destroy(sibling);assert.equal(h.read(siblingPin,0),91);
    h.release(siblingPin);
    const promoted=h.promote_bytes(source);
    assert.deepEqual(decode_control_ref32_v1(promoted.word),{slot_index:1,generation:2});
    assert.throws(()=>promotion_source_bytes(source),/SOURCE/);
    h.with_loan(promoted,'read',v=>assert.deepEqual([0,1,2,3].map(i=>v.read(i)),[7,8,9,10]));
    assert.throws(()=>h.acquire(prior,'read'),/AUTHORITY/);stale++;
    h.stop();peer.stop();
    assert.deepEqual(h.stats(),{phase:'retired',slots:0,draining:0,bytes:0,loans:0});
  }
  assert.equal(cycles,8190);assert.equal(stale,16380);assert.equal(foreign,8190);assert.equal(denied,64);
  console.log('TEMPORAL_GENERATION_FULL_PASS cycles='+cycles+' stale='+stale+' foreign='+foreign+' denied='+denied);
});
