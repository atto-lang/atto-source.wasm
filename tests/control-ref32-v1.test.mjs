import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTROL_REF32_STORAGE_ABI_V1, CONTROL_REF32_SLOT_BITS,
  CONTROL_REF32_GENERATION_BITS, CONTROL_REF32_SLOT_LIMIT,
  CONTROL_REF32_GENERATION_LIMIT, require_control_ref32_abi_v1,
  encode_control_ref32_v1, decode_control_ref32_v1
} from '../src/control-ref32-v1.mjs';

test('bit widths and ABI cannot be mistaken for actor offset or .NET actor token', () => {
  assert.equal(CONTROL_REF32_SLOT_BITS, 20);
  assert.equal(CONTROL_REF32_GENERATION_BITS, 12);
  assert.equal(CONTROL_REF32_SLOT_LIMIT, 1_048_575);
  assert.equal(CONTROL_REF32_GENERATION_LIMIT, 4095);
  assert.equal(CONTROL_REF32_STORAGE_ABI_V1, 'control_generation12_slot20_v1');
  require_control_ref32_abi_v1('control_generation12_slot20_v1');
  for (const invalid of ['control_generation20_slot12_v1', 'generation16_slot16',
    'generation20_slot12', 'offset8_plus_one', '', null, undefined, 0]) {
    assert.throws(() => require_control_ref32_abi_v1(invalid), /E_CONTROL_REF32_ABI/);
  }
});

test('unsigned high-bit and maximum word round trip without signed coercion', () => {
  assert.equal(decode_control_ref32_v1(0), null);
  for (const [index, generation, expected] of [
    [0, 1, 0x0010_0001], [0, 2048, 0x8000_0001],
    [CONTROL_REF32_SLOT_LIMIT - 1, 4095, 0xffff_ffff],
    [0, 4095, 0xfff0_0001], [CONTROL_REF32_SLOT_LIMIT - 1, 1, 0x001f_ffff]
  ]) {
    const value = encode_control_ref32_v1(index, generation);
    assert.equal(value, expected);
    assert.deepEqual(decode_control_ref32_v1(value), {slot_index:index, generation});
  }
});

test('reject zero fields, out-of-range slots, nonintegers and invalid words', () => {
  for (const [index, generation] of [[-1,1], [CONTROL_REF32_SLOT_LIMIT,1],
    [0,0], [0,4096], [0,-1], [0,1.5], [0,Infinity], [1n,1], ['1',1],
    [NaN,1], [undefined,1], [null,1]]) {
    assert.throws(() => encode_control_ref32_v1(index,generation), /E_CONTROL_REF32_BITS/);
  }
  for (const invalid of [-1, 1, 0x0010_0000, 0x8000_0000, 0x1_0000_0000,
    1.5, '1048577', 1n, null, undefined, NaN, Infinity]) {
    assert.throws(() => decode_control_ref32_v1(invalid), /E_CONTROL_REF32_BITS/);
  }
});

test('distinct domains can issue the same bits: codec never grants authority', () => {
  const actorLikeBits = encode_control_ref32_v1(0,1);
  const controlLikeBits = encode_control_ref32_v1(0,1);
  assert.equal(actorLikeBits, controlLikeBits);
  assert.deepEqual(Object.keys(decode_control_ref32_v1(controlLikeBits)).sort(), ['generation','slot_index']);
  // Only trusted runtime issuer/incarnation/type sidecars can authorize access.
});

test('scoped table rejects equal-bit foreign, cloned and stale tickets', async () => {
  const {ScopedControlRef32Table:Table} = await import('../src/control-ref32-v1.mjs');
  const a = new Table(1,2), b = new Table(1,2);
  const x = a.issue('a'), y = b.issue('b');
  assert.equal(x.word,y.word);
  for (const forged of [y,{word:x.word},structuredClone(x),x.word,null,undefined]) {
    assert.throws(()=>a.resolve(forged), /E_CONTROL_REF32_AUTHORITY/);
    assert.throws(()=>a.release(forged), /E_CONTROL_REF32_AUTHORITY/);
  }
  assert.equal(a.resolve(x),'a');
  assert.equal(b.resolve(y),'b');
  a.release(x);
  const z = a.issue(undefined);
  assert.notEqual(z.word,x.word);
  assert.equal(a.resolve(z),undefined);
  assert.throws(()=>a.release(x), /E_CONTROL_REF32_AUTHORITY/);
  assert.equal(a.resolve(z),undefined);
  a.release(z);
  assert.throws(()=>a.issue('wrapped'), /E_CONTROL_REF32_FULL/);
  a.retire();
  assert.throws(()=>a.resolve(z), /E_CONTROL_REF32_RETIRED/);
  const next = new Table(1,2), fresh = next.issue('next');
  assert.equal(fresh.word,x.word);
  assert.throws(()=>next.resolve(x), /E_CONTROL_REF32_AUTHORITY/);
  assert.equal(next.resolve(fresh),'next');
});
test('scoped table preserves independent slots and quarantines only exhausted slots', async () => {
  const {ScopedControlRef32Table:Table} = await import('../src/control-ref32-v1.mjs');
  const t = new Table(2,2), x=t.issue(1), y=t.issue(2);
  assert.throws(()=>t.issue(3), /E_CONTROL_REF32_FULL/);
  t.release(x);
  const z=t.issue(3);
  assert.equal(t.resolve(y),2);
  assert.equal(t.resolve(z),3);
  t.release(z);
  assert.throws(()=>t.issue(4), /E_CONTROL_REF32_FULL/);
  t.release(y);
  const w=t.issue(4);
  assert.equal(t.resolve(w),4);
  t.retire();
  t.retire();
  assert.throws(()=>t.release(w), /E_CONTROL_REF32_RETIRED/);
});
test('scoped table uses final generation without wrapping', async () => {
  const {ScopedControlRef32Table:Table} = await import('../src/control-ref32-v1.mjs');
  for(const bad of [0,-1,1.5,CONTROL_REF32_SLOT_LIMIT+1]) assert.throws(()=>new Table(bad), /E_CONTROL_REF32_CONFIG/);
  for(const bad of [0,-1,4096,1.5]) assert.throws(()=>new Table(1,bad), /E_CONTROL_REF32_CONFIG/);
  const t=new Table(1);
  for(let gen=1;gen<=4095;gen++){
    const x=t.issue(gen);
    assert.equal(decode_control_ref32_v1(x.word).generation,gen);
    assert.equal(t.resolve(x),gen);
    t.release(x);
    assert.throws(()=>t.resolve(x), /E_CONTROL_REF32_AUTHORITY/);
  }
  assert.throws(()=>t.issue(0), /E_CONTROL_REF32_FULL/);
});
