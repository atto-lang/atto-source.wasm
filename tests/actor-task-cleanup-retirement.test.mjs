import test from 'node:test';
import assert from 'node:assert/strict';
import {ActorTaskLedger} from '../src/actor-task-lifecycle.mjs';

test('normal completion drains full-width cleanup map in reverse order', () => {
  const l = new ActorTaskLedger(), t = l.admit();
  l.startOrResume(t);
  assert.throws(() => l.commitCleanup(t, 1), /registration/);
  for (let n = 0; n < 64; n++) l.commitCleanup(t, n);
  for (const bad of [-1, 0, 64, 1.5, 63n, '64']) assert.throws(() => l.commitCleanup(t, bad), /registration/);
  l.completeTurn(t);
  for (let n = 63; n >= 0; n--) {
    assert.equal(l.stage(t), 'cleanup-ready');
    assert.throws(() => l.retire(t), /quiescence/);
    const receipt = l.claimCleanup(t);
    assert.equal(receipt.ordinal, n);
    assert.throws(() => l.claimCleanup(t), /not ready/);
    assert.throws(() => l.confirmCleanupTurnReturned(t, {ordinal:n}), /receipt/);
    assert.throws(() => l.retire(t), /quiescence/);
    l.confirmCleanupTurnReturned(t, receipt);
    assert.throws(() => l.confirmCleanupTurnReturned(t, receipt), /receipt/);
  }
  assert.equal(l.stage(t), 'done');
  l.retire(t);
  assert.equal(l.isQuiescent(), true);
});

test('STOP during suspension retains cleanup until physical return and exclusive claim', () => {
  const l = new ActorTaskLedger(), t = l.admit(), sibling = l.admit();
  l.startOrResume(t); l.commitCleanup(t, 0); l.commitCleanup(t, 1);
  const wake = l.suspend(t);
  l.stop();
  assert.throws(() => l.cleanupCancelled(t), /quiescence/);
  assert.throws(() => l.claimCleanup(t), /not ready/);
  l.confirmSuspendedTurnReturned(t, wake);
  assert.throws(() => l.resumeFromWake(t, wake), /stopped/);
  l.cleanupCancelled(t);
  const r = l.claimCleanup(t);
  assert.equal(r.ordinal, 1);
  assert.throws(() => l.confirmCleanupTurnReturned(sibling, r), /receipt/);
  l.confirmCleanupTurnReturned(t, r);
  const last = l.claimCleanup(t);
  assert.equal(last.ordinal, 0);
  l.confirmCleanupTurnReturned(t, last);
  l.retire(t);
  l.cleanupCancelled(sibling); l.retire(sibling);
  assert.equal(l.isQuiescent(), true);
});

test('cleanup claim excludes other physical turns and preserves sibling obligations', () => {
  const l = new ActorTaskLedger(), a = l.admit(), b = l.admit();
  l.startOrResume(a); l.commitCleanup(a, 0); l.completeTurn(a);
  l.startOrResume(b); l.commitCleanup(b, 0);
  const wake = l.suspend(b);
  assert.throws(() => l.claimCleanup(a), /busy/);
  l.confirmSuspendedTurnReturned(b, wake);
  const r = l.claimCleanup(a);
  assert.throws(() => l.resumeFromWake(b, wake), /busy/);
  l.confirmCleanupTurnReturned(a, r); l.retire(a);
  l.resumeFromWake(b, wake); l.completeTurn(b);
  const s = l.claimCleanup(b);
  assert.throws(() => l.confirmCleanupTurnReturned(b, r), /receipt/);
  l.confirmCleanupTurnReturned(b, s); l.retire(b);
  assert.equal(l.isQuiescent(), true);
});

test('fatal incomplete cleanup quarantines without refund or dispatch', () => {
  const l = new ActorTaskLedger(), a = l.admit(), b = l.admit();
  l.startOrResume(a); l.commitCleanup(a, 0); l.completeTurn(a);
  l.startOrResume(b); l.commitCleanup(b, 0); l.completeTurn(b);
  const r = l.claimCleanup(a);
  assert.throws(() => l.quarantineCleanupTurn(a, {ordinal:0}), /receipt/);
  l.quarantineCleanupTurn(a, r);
  assert.equal(l.stage(a), 'quarantined');
  assert.throws(() => l.retire(a), /quiescence/);
  assert.throws(() => l.claimCleanup(b), /quarantined/);
  assert.throws(() => l.admit(), /stopped/);
  assert.equal(l.outstanding, 2);
});

test('transitive cancellation retains every descendant through physical retirement', () => {
  for (let depth = 2; depth <= 8; depth++) {
    const l = new ActorTaskLedger({capacity: depth + 1});
    const sibling = l.admit(), chain = [l.admit()];
    for (let i = 0; i < depth; i++) {
      const t = chain[i];
      l.startOrResume(t);
      l.commitCleanup(t, 0); l.commitCleanup(t, 1);
      if (i + 1 < depth) { chain.push(l.admit(t)); l.completeTurn(t); }
    }
    const leaf = chain.at(-1), wake = l.suspend(leaf);
    l.requestCancel(chain[0]); l.requestCancel(chain[0]);
    assert.equal(l.isCancellationRequested(sibling), false);
    assert.equal(l.outstanding, depth + 1);
    for (const t of chain) assert.equal(l.isCancellationRequested(t), true);
    assert.throws(() => l.cleanupCancelled(leaf), /quiescence/);
    assert.throws(() => l.claimCleanup(chain[0]), /busy/);
    l.confirmSuspendedTurnReturned(leaf, wake);
    assert.throws(() => l.resumeFromWake(leaf, wake), /cancelled/);
    l.cleanupCancelled(leaf);
    for (const t of chain) {
      const r1 = l.claimCleanup(t); assert.equal(r1.ordinal, 1);
      l.confirmCleanupTurnReturned(t, r1);
      const r0 = l.claimCleanup(t); assert.equal(r0.ordinal, 0);
      assert.throws(() => l.confirmCleanupTurnReturned(t, r1), /receipt/);
      l.confirmCleanupTurnReturned(t, r0);
      assert.equal(l.stage(t), 'done');
      if (t !== leaf) assert.throws(() => l.retire(t), /nested task/);
    }
    for (const t of [...chain].reverse()) l.retire(t);
    assert.equal(l.outstanding, 1);
    l.startOrResume(sibling); l.completeTurn(sibling); l.retire(sibling);
    assert.equal(l.isQuiescent(), true);
    const replacement = l.admit();
    assert.throws(() => l.startOrResume(leaf), /stale/);
    assert.throws(() => l.resumeFromWake(replacement, wake), /WAKE ticket/);
    l.startOrResume(replacement); l.completeTurn(replacement); l.retire(replacement);
    assert.equal(l.isQuiescent(), true);
  }
});
