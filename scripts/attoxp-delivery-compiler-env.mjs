import assert from 'node:assert/strict';
import {isAbsolute} from 'node:path';

export const DELIVERY_LLVM_SOURCE_SHA = '05a09fc1f66b26ce890e14dd85369ed4e289c989';
const scopedKeys = [
  'ATTOXP_DELIVERY_LLVM_COMPILER',
  'ATTOXP_DELIVERY_LLVM_COMPILER_SHA256',
  'ATTOXP_DELIVERY_LLVM_SOURCE_SHA',
];

// The general test suite gets a delivery-specific compiler. Do not activate
// unrelated compiler suites or mix partial scoped evidence with legacy inputs.
export function deliveryCompilerEvidence(env = process.env) {
  const scoped = scopedKeys.some(key => env[key] !== undefined);
  const compiler = env[scoped ? scopedKeys[0] : 'ORESLANG_LLVM_COMPILER'];
  const compilerSha256 = env[scoped ? scopedKeys[1] : 'ORESLANG_LLVM_COMPILER_SHA256'];
  assert.ok(typeof compiler === 'string' && compiler.length > 0 &&
    typeof compilerSha256 === 'string' && compilerSha256.length > 0,
    'missing compiler evidence');
  assert.match(compilerSha256, /^[a-f0-9]{64}$/, 'invalid compiler digest');
  if (scoped) {
    assert.ok(isAbsolute(compiler), 'delivery compiler path must be absolute');
    assert.equal(env[scopedKeys[2]], DELIVERY_LLVM_SOURCE_SHA,
      'delivery compiler source pin mismatch');
  }
  return Object.freeze({compiler, compilerSha256});
}
