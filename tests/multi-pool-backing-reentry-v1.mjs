import assert from 'node:assert/strict';
import {createScopedBackingBank as make} from '../src/multi-pool-scoped-backing-v1.mjs';
for (const mode of ['array-buffer','linear-memory']) {
 let cases=0;
 for (let i=0;i<64;i++) {
  // Reentrant close must be observed after staging, before debit.
  const a=make([4,3],2,mode);
  const r=[4,3]; Object.defineProperty(r,1,{get(){a.close();return 3;}});
  assert.equal(a.reserve(r),null,'closed during staging');
  assert.deepEqual(a.snapshot(),[0n,0n]);assert(a.isDrained());cases++;
  // Inner admission changes available capacity. Outer denial is inert.
  const b=make([4,3],2,mode);let inner;
  const q=[4,3];Object.defineProperty(q,1,{get(){inner=b.reserve([4,3]);return 3;}});
  assert.equal(b.reserve(q),null,'nested capacity denial');assert(inner);
  b.write(inner,0,0,91);assert.deepEqual(b.snapshot(),[4n,3n]);
  assert.equal(b.read(inner,0,0),91);assert(b.release(inner));assert(b.isDrained());cases++;
  // Nested release must be scrubbed before the outer reservation reuses storage.
  const c=make([4,3],1,mode),old=c.reserve([4,3]);assert(old);
  c.write(old,0,0,255);c.write(old,1,2,255);
  const reuse=[4,3];Object.defineProperty(reuse,1,{get(){assert(c.release(old));return 3;}});
  const next=c.reserve(reuse);assert(next,'slot must be selected after staging');
  assert.notEqual(next,old);assert.equal(c.read(next,0,0),0);assert.equal(c.read(next,1,2),0);
  assert.equal(c.release(old),false);assert(c.release(next));assert(c.isDrained());cases++;
  // Throwing input leaves only explicitly completed nested operations.
  const d=make([4,3],2,mode);let nested;
  const bad=[1,1];Object.defineProperty(bad,1,{get(){nested=d.reserve([2,1]);throw Error('staging failed');}});
  assert.throws(()=>d.reserve(bad),/staging failed/);assert(nested);
  assert.deepEqual(d.snapshot(),[2n,1n]);assert(d.release(nested));assert(d.isDrained());cases++;
 }
 console.log(`BANK_REENTRY_PASS mode=${mode} cases=${cases}`);
}
