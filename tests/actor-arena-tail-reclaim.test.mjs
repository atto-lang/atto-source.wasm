import test from 'node:test';
import assert from 'node:assert/strict';
import {ActorArena} from '../src/actor-arena.mjs';
const PAGE = 65536;
test('persistent suffix drop restores the entire contiguous empty page', () => {
  const a = new ActorArena({actorId: 1, incarnation: 1});
  const t = a.beginTurn();
  try {
    const h = a.allocPersistent(t, 1);
    a.write(t, h, Uint8Array.of(91));
    a.dropPersistent(t, h);
    assert.throws(() => a.read(t, h), /stale/);
    const whole = a.allocPersistent(t, PAGE);
    assert.deepEqual(a.read(t, whole), new Uint8Array(PAGE));
    assert.throws(() => a.allocPersistent(t, 1), /quota exhausted/);
    a.dropPersistent(t, whole);
  } finally { a.endTurn(t); a.retire(); }
});
test('adjacent interior free range and dropped suffix coalesce with unused tail', () => {
  const a = new ActorArena({actorId: 2, incarnation: 1});
  const t = a.beginTurn();
  try {
    const keep = a.allocPersistent(t, 16);
    const middle = a.allocPersistent(t, 17);
    const suffix = a.allocPersistent(t, 31);
    a.write(t, keep, new Uint8Array(16).fill(7));
    a.write(t, middle, new Uint8Array(17).fill(8));
    a.write(t, suffix, new Uint8Array(31).fill(9));
    a.dropPersistent(t, middle);
    assert.throws(() => a.allocPersistent(t, PAGE - 16), /quota exhausted/);
    a.dropPersistent(t, suffix);
    const rest = a.allocPersistent(t, PAGE - 16);
    assert.deepEqual(a.read(t, rest), new Uint8Array(PAGE - 16));
    assert.deepEqual(a.read(t, keep), new Uint8Array(16).fill(7));
    assert.throws(() => a.dropPersistent(t, middle), /stale/);
    assert.throws(() => a.read(t, suffix), /stale/);
    a.dropPersistent(t, rest);
    a.dropPersistent(t, keep);
  } finally { a.endTurn(t); a.retire(); }
});
test('repeated tail reclaim preserves older handles across turns', () => {
  const a = new ActorArena({actorId: 3, incarnation: 1});
  let t = a.beginTurn();
  try {
    const keep = a.allocPersistent(t, 8);
    a.write(t, keep, new Uint8Array(8).fill(42));
    for (let i=0;i<16;i++) {
      const h=a.allocPersistent(t,PAGE-8);
      assert.deepEqual(a.read(t,h),new Uint8Array(PAGE-8));
      a.write(t,h,new Uint8Array(PAGE-8).fill(i+1));
      a.dropPersistent(t,h);
      assert.throws(()=>a.read(t,h),/stale/);
      a.endTurn(t); t=a.beginTurn();
      assert.deepEqual(a.read(t,keep),new Uint8Array(8).fill(42));
    }
    a.dropPersistent(t,keep);
    const whole=a.allocPersistent(t,PAGE);
    assert.deepEqual(a.read(t,whole),new Uint8Array(PAGE));
    a.dropPersistent(t,whole);
  } finally { a.endTurn(t); a.retire(); }
});
