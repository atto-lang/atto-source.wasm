// Actual ATP1 compiler project boundary, not replay guest execution.
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler, verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const [path, digest] = process.argv.slice(2);
assert.equal(process.argv.length, 4);
assert.match(digest ?? '', /^[a-f0-9]{64}$/);
const info = await stat(path);
assert.ok(info.isFile() && info.size >= 8 && info.size <= 64*1024*1024);
const bytes = await readFile(path);
await verifyCompilerBytes(bytes, digest, info.size);
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)), []);
const compiler = await createCompiler(bytes);
const decoder = new TextDecoder('utf-8', {fatal:true});
const hash = b => createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const files = [];
for (const [name, expected] of [
  ['native-replay-stream-contract.atto', 'c38dde38a38d061f31b1455568e9162d5703022b'],
  ['replay_stream.atto', 'd223d1ac27c0684214173a8d87429f5aae5484ec']
]) {
  const b = await readFile(new URL('../contracts/replay_stream_v1/'+name, import.meta.url));
  assert.equal(hash(b), expected);
  files.push([name, decoder.decode(b)]);
}
const positive = [
  ['main.atto', "import * as math from './math.atto'; pub fnc main(): int { return math.double(21); }"],
  ['math.atto', 'pub fnc double(int x): int { return x+x; }']
];
function recover(profile) {
  const r = compiler.compileProject(positive, 0, profile);
  assert.equal(r.ok, true, JSON.stringify(r.diagnostics));
  const m = new WebAssembly.Module(r.wasm);
  assert.deepEqual(WebAssembly.Module.imports(m), []);
  const x = new WebAssembly.Instance(m, {}).exports;
  assert.equal(x.main(), 42n);
  assert.equal(x.panic_code.value, 0);
}
const denials = [];
for (const profile of ['direct','transitive']) {
  recover(profile);
  for (const records of [files, files.slice().reverse()]) {
    const entry = records.findIndex(([name])=>name==='native-replay-stream-contract.atto');
    const first = compiler.compileProject(records, entry, profile);
    assert.equal(first.ok, false, 'Replay project accepted: require actual 80-receipt execution before changing this gate');
    assert.equal('wasm' in first, false);
    assert.equal('esm' in first, false);
    assert.ok(first.diagnostics.length > 0);
    for (const d of first.diagnostics) {
      assert.ok(Number.isInteger(d.line) && d.line >= 1);
      assert.ok(Number.isInteger(d.column) && d.column >= 1);
      assert.ok(typeof d.message === 'string' && d.message.length > 0);
      if (d.fileIndex !== undefined) assert.ok(Number.isInteger(d.fileIndex) && d.fileIndex >= 0 && d.fileIndex < records.length);
    }
    assert.deepEqual(compiler.compileProject(records, entry, profile), first);
    denials.push({profile, entry, diagnostics:first.diagnostics});
    recover(profile);
  }
}
console.log(JSON.stringify({status:'PASS',scope:'EXACT_TWO_FILE_PROJECT_ADMISSION_ONLY',compiler_sha256:digest,denials,artifact_free_rejections:4,positive_guest_executions:6,replay_guest_executed:0}));
