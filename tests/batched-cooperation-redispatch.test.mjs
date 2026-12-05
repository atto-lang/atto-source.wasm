import test from 'node:test';
import assert from 'node:assert/strict';
import {BatchedCooperationMeter} from '../src/batched-cooperation.mjs';

for (const interval of [128, 512]) {
  test(`redispatch retains task-owned phase at interval ${interval}`, () => {
    const meter = new BatchedCooperationMeter(interval);
    let total = 0, polls = 0;
    for (let turn = 0; turn < 10000; ++turn) {
      meter.begin_dispatch();
      assert.equal(meter.completed, 0);
      assert.equal(meter.phase, total % interval);
      for (let work = 1; work <= 127; ++work) {
        ++total;
        const due = meter.commit_batch(1, ({completed, overdue}) => {
          ++polls;
          assert.equal(completed, work);
          assert.equal(overdue, false);
        });
        assert.equal(due, total % interval === 0);
      }
      assert.equal(meter.completed, 127);
    }
    assert.equal(polls, Math.floor(total / interval));
  });
  test(`throwing callback retains phase across dispatch at interval ${interval}`, () => {
    const meter = new BatchedCooperationMeter(interval);
    meter.commit_batch(interval - 1, () => assert.fail('premature callback'));
    assert.throws(() => meter.commit_batch(2, () => { throw Error('checkpoint failed'); }), /checkpoint failed/);
    assert.equal(meter.phase, 1);
    meter.begin_dispatch();
    assert.equal(meter.completed, 0);
    assert.equal(meter.phase, 1);
    assert.equal(meter.commit_batch(interval - 1, ({completed}) => {
      assert.equal(completed, interval - 1);
    }), true);
    assert.equal(meter.phase, 0);
  });
}
