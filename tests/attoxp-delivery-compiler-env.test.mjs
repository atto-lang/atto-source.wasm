import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryCompilerEvidence, DELIVERY_LLVM_SOURCE_SHA} from '../scripts/attoxp-delivery-compiler-env.mjs';
const digest = 'a'.repeat(64);
const legacy = {ORESLANG_LLVM_COMPILER: '/legacy/oreslang-llvmc', ORESLANG_LLVM_COMPILER_SHA256: digest};
const scoped = {
  ATTOXP_DELIVERY_LLVM_COMPILER: '/tmp/delivery/oreslang-llvmc',
  ATTOXP_DELIVERY_LLVM_COMPILER_SHA256: digest,
  ATTOXP_DELIVERY_LLVM_SOURCE_SHA: DELIVERY_LLVM_SOURCE_SHA,
};
test('legacy dedicated workflow keeps its exact compiler digest requirement', () => {
  assert.deepEqual(deliveryCompilerEvidence(legacy), {compiler: legacy.ORESLANG_LLVM_COMPILER, compilerSha256: digest});
});
test('scoped delivery compiler takes precedence without mutating global evidence', () => {
  const env = {...legacy, ...scoped};
  const before = {...env};
  assert.deepEqual(deliveryCompilerEvidence(env), {compiler: scoped.ATTOXP_DELIVERY_LLVM_COMPILER, compilerSha256: digest});
  assert.deepEqual(env, before);
});
test('missing and partial scoped evidence fails even if legacy inputs exist', () => {
  assert.throws(() => deliveryCompilerEvidence({}), /missing compiler evidence/);
  for (const key of Object.keys(scoped)) {
    const env = {...legacy, ...scoped}; delete env[key];
    assert.throws(() => deliveryCompilerEvidence(env), /missing compiler evidence|source pin mismatch/);
  }
});
test('wrong source, relative scoped path and malformed digests fail closed', () => {
  assert.throws(() => deliveryCompilerEvidence({...scoped, ATTOXP_DELIVERY_LLVM_SOURCE_SHA: '0'.repeat(40)}), /source pin mismatch/);
  assert.throws(() => deliveryCompilerEvidence({...scoped, ATTOXP_DELIVERY_LLVM_COMPILER: 'relative'}), /absolute/);
  for (const value of ['bad', 'A'.repeat(64), '0'.repeat(63)]) {
    assert.throws(() => deliveryCompilerEvidence({...scoped, ATTOXP_DELIVERY_LLVM_COMPILER_SHA256: value}), /invalid compiler digest/);
    assert.throws(() => deliveryCompilerEvidence({...legacy, ORESLANG_LLVM_COMPILER_SHA256: value}), /invalid compiler digest/);
  }
});
