#!/usr/bin/env node
// Artifact-driven lifecycle qualification. This is not a compiler
// and never downloads, publishes, or substitutes compiler Wasm bytes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const [compilerPath, samplePath, compilerSha, sampleBlob] = process.argv.slice(2);
if (process.argv.length !== 6 || !/^[a-f0-9]{64}$/.test(compilerSha ?? '') ||
    !/^[a-f0-9]{40}$/.test(sampleBlob ?? '')) {
  throw new Error('Usage: node scripts/verify-vrtl-lifecycle-wasm.mjs <compiler.wasm> <lifecycle.atto> <compiler_sha256> <sample_git_blob_sha1>');
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const gitBlob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
assert.equal(sampleBlob, 'b2e900250142f1d2b0a05d503427c1da5e1d5aec', 'canonical lifecycle blob required');
const compilerBytes = readFileSync(compilerPath);
const sampleBytes = readFileSync(samplePath);
assert.equal(sha256(compilerBytes), compilerSha, 'unreviewed compiler digest');
assert.equal(gitBlob(sampleBytes), sampleBlob, 'sample does not match pinned lifecycle blob');
assert.ok(WebAssembly.validate(compilerBytes), 'invalid compiler wasm');
const compilerModule = new WebAssembly.Module(compilerBytes);
assert.deepEqual(WebAssembly.Module.imports(compilerModule), [], 'compiler must have zero host imports');
const api = new WebAssembly.Instance(compilerModule, {}).exports;
assert.equal(api.abi_version(), 2, 'unknown compiler ABI');
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal: true});

function compile(source) {
  const data = encoder.encode(source);
  assert.ok(data.length <= api.input_capacity(), 'source limit');
  const mem = new Uint8Array(api.memory.buffer);
  const ptr = api.input_ptr();
  assert.ok(ptr >= 0 && ptr + data.length <= mem.length, 'invalid input bounds');
  mem.set(data, ptr);
  if (api.compile(data.length) !== 0) {
    assert.equal(api.result_length(), 0, 'compiler emitted output after failure');
    const errorMemory = new Uint8Array(api.memory.buffer);
    const offset = api.error_ptr();
    assert.ok(offset >= 0 && offset < errorMemory.length, 'invalid diagnostic offset');
    let end = offset;
    while (end < errorMemory.length && errorMemory[end]) end++;
    assert.ok(end < errorMemory.length, 'unterminated diagnostic');
    return {ok: false, diagnostic: decoder.decode(errorMemory.subarray(offset, end))};
  }
  const outputMemory = new Uint8Array(api.memory.buffer);
  const offset = api.result_ptr(), length = api.result_length();
  assert.ok(length > 0 && length <= 1 << 20 && offset >= 0 && offset + length <= outputMemory.length,
    'invalid compiled guest bounds');
  const guest = outputMemory.slice(offset, offset + length);
  assert.ok(WebAssembly.validate(guest), 'invalid emitted guest wasm');
  return {ok: true, wasm: guest};
}

function execute(name, body) {
  const source = decoder.decode(sampleBytes) + '\npub fnc main(): int {\n' + body + '\n}\n';
  const first = compile(source);
  assert.ok(first.ok, name + ': compiler rejected exact source: ' + first.diagnostic);
  const second = compile(source);
  assert.ok(second.ok, name + ': repeat compilation rejected');
  assert.deepEqual(first.wasm, second.wasm, name + ': nondeterministic guest bytes');
  const module = new WebAssembly.Module(first.wasm);
  const allowed = new Set(['print_i64','print_bool','print_str','print_newline','print_f64',
    'actor_spawn','actor_send','state_register','state_enter','state_leave']);
  for (const item of WebAssembly.Module.imports(module))
    assert.ok(item.module === 'atto' && item.kind === 'function' && allowed.has(item.name),
      name + ': unexpected import');
  const deny = () => { throw Error('unexpected guest effect'); };
  const instance = new WebAssembly.Instance(module, {atto:Object.fromEntries([...allowed].map(x=>[x,deny]))});
  assert.equal(instance.exports.main(),42n);
  assert.equal(instance.exports.panic_code.value,0);
  return {name,guest_sha256:sha256(first.wasm),guest_bytes:first.wasm.length,result:'42',panic:0};
}
const fixture=execute('fixture','return lifecycle_fixture();');
const table=[[0,0,0,0,0,0],[0,0,0,0,0,0],[0,0,2,0,3,0],
             [0,0,0,3,3,0],[0,0,0,0,0,0],[0,0,0,0,0,0]];
let body='';
for(let i=0;i<6;i++)for(let j=0;j<6;j++)
  body += `if !(lifecycle_transition(${i-1}, ${j-1}) eq ${table[i][j]}) then return ${1+i*6+j}; fi\n`;
const matrix=execute('matrix-36',body+'return 42;');
console.log(JSON.stringify({status:'PASS',profile:'browser-compiler-wasm-lifecycle',compiler_sha256:compilerSha,
  source_git_blob:sampleBlob,fixture_checks:13,matrix_cases:36,guests:[fixture,matrix]}));
