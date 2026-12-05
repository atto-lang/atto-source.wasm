import test from 'node:test';
import assert from 'node:assert/strict';
import { PinnedContinuationGate } from '../src/pinned-continuation-gate.mjs';

// Host logical retirement only: no proof of physical guest memory pinning.
function* permutations(xs) {
  if (!xs.length) { yield []; return; }
  for (let i = 0; i < xs.length; i++) {
    for (const suffix of permutations(xs.filter((_, j) => i !== j)))
      yield [xs[i], ...suffix];
  }
}
test('every ordering of terminal, broker, resume, loan release and retirement edges', () => {
  const ticket = {actorId:1,generation:Number.MAX_SAFE_INTEGER,operationId:1};
  const stale = {...ticket,generation:ticket.generation-1};
  let orders = 0, checkpoints = 0, admitted = 0, denied = 0, retiredDuringOrder = 0;
  for (const terminal of ['success','failure','cancelled','timed_out','closed']) {
    for (const modes of [['shared','shared'],['exclusive']]) {
      for (const order of permutations(['settle','ack','claim','finish','release0','release1','retire'])) {
        const gate = new PinnedContinuationGate(ticket);
        const receipts = modes.map((mode,i) => gate.acquire(ticket,i+1,mode));
        assert(receipts.every(Boolean));
        const m = {phase:0,live:modes.map(() => true),retired:false};
        function apply(op) {
          let expected, actual;
          const phases = ['settle','ack','claim','finish'];
          const phase = phases.indexOf(op);
          if (phase >= 0) {
            expected = m.phase === phase;
            actual = [() => gate.settle(ticket,terminal),() => gate.brokerAcknowledge(ticket),
              () => gate.claimResume(ticket),() => gate.finishResume(ticket)][phase]();
            if (expected) m.phase++;
          } else if (op === 'retire') {
            expected = m.phase === 4 && !m.live.some(Boolean) && !m.retired;
            actual = gate.tryRetire(ticket);
            if (expected) m.retired = true;
          } else {
            const i = Number(op.at(-1));
            expected = m.live[i] === true;
            actual = gate.release(ticket,i+1,receipts[i]);
            if (expected) m.live[i] = false;
          }
          assert.equal(actual,expected,op);
          assert.equal(gate.terminal,m.phase ? terminal : null);
          assert.equal(gate.retired,m.retired);
          assert.equal(gate.liveReceipts,m.live.filter(Boolean).length);
          assert.deepEqual(gate.loanState,{shared:m.live.filter((x,i)=>x&&modes[i]==='shared').length,
            exclusive:m.live.some((x,i)=>x&&modes[i]==='exclusive')});
          assert.equal(gate.tryRetire(stale),false);
          for (let i=0;i<receipts.length;i++) assert.equal(gate.release(stale,i+1,receipts[i]),false);
          return expected;
        }
        for (const op of order) {
          if (apply(op)) admitted++; else denied++;
          checkpoints++;
        }
        if (m.retired) retiredDuringOrder++;
        // Valid cleanup sequence must finish regardless of earlier denials.
        for (const op of ['settle','ack','claim','finish','release0','release1','retire']) apply(op);
        assert.equal(gate.retired,true);
        assert.equal(gate.tryRetire(ticket),false);
        assert.equal(gate.liveReceipts,0);
        orders++;
      }
    }
  }
  assert.equal(orders,50400);
  assert.equal(checkpoints,352800);
  assert(admitted>0&&denied>0&&retiredDuringOrder>0);
  console.log(`PINNED_ORDER_PASS orders=${orders} checkpoints=${checkpoints} admitted=${admitted} denied=${denied} retired=${retiredDuringOrder}`);
});
