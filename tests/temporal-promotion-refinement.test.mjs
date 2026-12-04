import test from 'node:test';
import assert from 'node:assert/strict';
import {TemporalControlRef32Table as Heap, make_promotion_source, promotion_source_bytes} from '../src/temporal-control-ref32-v1.mjs';

test('bounded sequential promotion refinement: deny, retry, consume, STOP and reclaim', () => {
  let schedules = 0;
  for (const capacity of [1, 2, 3]) for (const budget of [1, 2, 3, 4])
    for (const generation of [1, 2]) for (const size of [1, 2, 3, 4, 5])
      for (const initial of ['empty','full','closed','exhausted']) {
        const h = new Heap(capacity,budget,2,generation);
        const other = new Heap(1,5,1);
        if (initial === 'full') for (let i=0;i<Math.min(capacity,budget);i++) h.allocate(1);
        if (initial === 'closed') h.stop();
        if (initial === 'exhausted') for (let i=0;i<capacity;i++)
          for (let j=0;j<generation;j++) h.destroy(h.allocate(1));
        const input = Uint8Array.from({length:size},(_,i)=>i+17);
        const source = make_promotion_source(input);
        const expected = input.slice(); input.fill(0);
        const before = h.stats();
        const admitted = initial === 'empty' && size<=budget;
        let destination=h, ticket;
        if (admitted) ticket=h.promote_bytes(source);
        else {
          assert.throws(()=>h.promote_bytes(source),RangeError);
          assert.deepEqual(h.stats(),before);
          assert.deepEqual(promotion_source_bytes(source),expected);
          destination=other; ticket=other.promote_bytes(source);
        }
        assert.throws(()=>h.promote_bytes(source),/E_TEMPORAL_SOURCE/);
        assert.throws(()=>other.promote_bytes(source),/E_TEMPORAL_SOURCE/);
        assert.throws(()=>promotion_source_bytes(source),/E_TEMPORAL_SOURCE/);
        let view;
        destination.with_loan(ticket,'read',r=>{
          view=r; destination.stop();
          for(let i=0;i<size;i++) assert.equal(r.read(i),expected[i]);
          assert.equal(destination.stats().phase,'draining');
        });
        assert.throws(()=>view.read(0),/E_TEMPORAL_AUTHORITY/);
        h.stop();other.stop();
        for(const heap of [h,other]) assert.deepEqual(heap.stats(),{phase:'retired',slots:0,draining:0,bytes:0,loans:0});
        schedules++;
      }
  assert.equal(schedules,480);
  console.log(`PROMOTION_REFINEMENT_PASS schedules=${schedules} HOST_ONLY`);
});
