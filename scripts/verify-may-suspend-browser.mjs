#!/usr/bin/env node
// Digest-pinned compiler artifact in a bounded test environment. Experimental
// public builds do not establish independent artifact/release approval.
// No download, publication, sandbox claim, or synthetic guest substitution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {createCompiler, verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';

const [compilerPath, expectedDigest, fixtureDir] = process.argv.slice(2);
if (process.argv.length !== 5 || !/^[a-f0-9]{64}$/.test(expectedDigest ?? '') || !fixtureDir)
  throw Error('Usage: node scripts/verify-may-suspend-browser.mjs <reviewed-compiler.wasm> <sha256> <local pinned fixture directory>');
const pins = [
  {
    "id": "short_no_await",
    "kind": "pass",
    "blob": "bfe51f4d56e2d6a2363b393e0d0931299dc826a8"
  },
  {
    "id": "short_skipped_await",
    "kind": "pass",
    "blob": "67390ca6b895324259237ba783daa8be101787de"
  },
  {
    "id": "short_unmarked_call",
    "kind": "fail",
    "blob": "8a3ccf36cae988715cba11dee9aaf788fb50596e"
  },
  {
    "id": "long_no_await",
    "kind": "pass",
    "blob": "b91dd43979a5bcef15b4f45f09c985824b31c41d"
  },
  {
    "id": "long_skipped_await",
    "kind": "pass",
    "blob": "fa4fa17ac9df04591900bc657e05d4352dea17fc"
  },
  {
    "id": "long_unmarked_call",
    "kind": "fail",
    "blob": "d04b741910c1386d9db40da20c1c802b2bd43696"
  },
  {
    "id": "hourglass_no_await",
    "kind": "pass",
    "blob": "1ae9ec60498ba7478bc453454b85f5017f2b58f6"
  },
  {
    "id": "hourglass_skipped_await",
    "kind": "pass",
    "blob": "4fc6f81fce540ec9397888ec97eb07e30c7f6a9d"
  },
  {
    "id": "hourglass_unmarked_call",
    "kind": "fail",
    "blob": "8f129846886973e99c56a6004e2f867e036154b5"
  },
  {
    "id": "partial_no_await",
    "kind": "pass",
    "blob": "d860a8f8b7560d564068ef3da2421ca317a8e533"
  },
  {
    "id": "partial_skipped_await",
    "kind": "pass",
    "blob": "7bbcfb291e4f5623d1923190969997397192c81d"
  },
  {
    "id": "partial_unmarked_call",
    "kind": "fail",
    "blob": "86fdf0b89fe8d15f7f06f555111fb7437d9c073a"
  }
];
const sourceCommit = '5f080e94fd473d890fc08747bfbc8a45e04451b3';
const decoder = new TextDecoder('utf-8', {fatal:true});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const blob = bytes => createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const MAX_COMPILER_BYTES = 64 * 1024 * 1024;
const size = statSync(compilerPath).size;
assert.ok(size > 8 && size <= MAX_COMPILER_BYTES, 'compiler size outside focused proof bound');
const compilerBytes = readFileSync(compilerPath);
await verifyCompilerBytes(compilerBytes, expectedDigest, size);
const compilerModule = new WebAssembly.Module(compilerBytes);
assert.deepEqual(WebAssembly.Module.imports(compilerModule), [], 'compiler must have no host imports');
const compiler = await createCompiler(compilerBytes);
function runReadyGuest(bytes) {
  assert.ok(WebAssembly.validate(bytes));
  const module = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const sections = WebAssembly.Module.customSections(module, 'atto.task.v1');
  assert.equal(sections.length, 1);
  assert.deepEqual([...new Uint8Array(sections[0])], [1]);
  const api = new WebAssembly.Instance(module, {}).exports;
  assert.equal(api.main, undefined, 'scalar entry cannot substitute for task ABI');
  for (const name of ['main','resume','request','result','close'])
    assert.equal(typeof api['atto_task_'+name], 'function');
  assert.ok(api.panic_code instanceof WebAssembly.Global);
  const handle = api.atto_task_main();
  assert.equal(typeof handle, 'bigint');
  assert.notEqual(handle, 0n);
  assert.equal(api.atto_task_resume(handle, 0n), 0, 'unexpected host request');
  assert.equal(api.atto_task_result(handle), 42n);
  api.atto_task_close(handle);
  assert.equal(api.panic_code.value, 0);
}
function verify(source, kind) {
  const result = compiler.compile(source);
  if (kind === 'fail') {
    assert.equal(result.ok, false, 'unmarked explicit suspension compiled');
    assert.equal(result.wasm, undefined);
    assert.ok(result.diagnostics.some(d => /\bE_(?:SUSPEND|EFFECT)\b/.test(d.message)),
      'unexpected diagnostic: '+JSON.stringify(result.diagnostics));
    return null;
  }
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  runReadyGuest(result.wasm);
  const repeated = compiler.compile(source);
  assert.equal(repeated.ok, true, JSON.stringify(repeated.diagnostics));
  assert.deepEqual(repeated.wasm, result.wasm, 'non-deterministic output');
  return digest(result.wasm);
}
let positive = 0, negative = 0;
for (const pin of pins) {
  const bytes = readFileSync(join(fixtureDir, pin.id+'.atto'));
  assert.equal(blob(bytes), pin.blob, 'fixture identity mismatch: '+pin.id);
  const guest = verify(decoder.decode(bytes), pin.kind);
  if (pin.kind === 'pass') positive++; else negative++;
  console.log(JSON.stringify({case:pin.id, source_blob:pin.blob, guest_sha256:guest, result:'PASS'}));
}
assert.equal(positive, 8); assert.equal(negative, 4);
// Independent controls, not substitutes for the original 12 pinned cases.
verify('pub susp fnc main(): int { return await (40 + 2); }\n', 'pass');
verify('pub fnc main(): int { return await 42; }\n', 'fail');
verify('pub fnc main(): int { return 42 |> await; }\n', 'fail');
verify('pub fnc main(): int { if false { return await 41; } return 42; }\n', 'fail');
console.log(JSON.stringify({status:'PASS',compiler_sha256:expectedDigest,source_registry_commit:sourceCommit,
  pinned_positive:positive,pinned_negative:negative,extra_positive:1,extra_negative:3,
  scope:'digest-pinned compiler Wasm artifact -> emitted task ABI -> immediate guest execution',
  artifact_approval:'NOT_ESTABLISHED_BY_GATE',
  external_requests:0,allocation:'NOT_OBSERVED',internal_event_count:'NOT_OBSERVED'}));
