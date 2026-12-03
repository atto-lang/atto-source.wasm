import assert from 'node:assert/strict';
import test from 'node:test';
import {linkScalarHostImports} from '../src/portable-host-link.mjs';
import * as values from './fixtures/portable-host-values.mjs';

const name = s => [s.length, ...new TextEncoder().encode(s)];
const section = (id, data) => [id, data.length, ...data];
// Actual core Wasm: main = imported answer() + imported immutable i64 offset.
function fixture(globalType = 0x7e, mutable = 0, namespace = 'host.globals') {
  return Uint8Array.from([
    0,97,115,109,1,0,0,0,
    ...section(1,[1,0x60,0,1,0x7e]),
    ...section(2,[2,...name('host.math'),...name('answer'),0,0,
      ...name(namespace),...name('offset'),3,globalType,mutable]),
    ...section(3,[1,0]),
    ...section(7,[2,...name('main'),0,1,...name('offset'),3,0]),
    ...section(10,[1,7,0,0x10,0,0x23,0,0x7c,0x0b])
  ]);
}
const grants = (namespace = 'host.globals', offset = values.offset) => [
  {namespace:'host.math',name:'answer',kind:'function',value:values.answer},
  {namespace,name:'offset',kind:'global',value:offset}
];
test('real Wasm links local ESM exports and immutable i64 globals', async () => {
  const esm = await import('./fixtures/portable-host-values.mjs');
  assert.equal(esm, values);
  const module = new WebAssembly.Module(fixture());
  const imports = linkScalarHostImports(module, grants());
  const guest = new WebAssembly.Instance(module, imports);
  assert.equal(guest.exports.main(),42n);
  assert.equal(guest.exports.offset.value,2n);
  assert.throws(() => {guest.exports.offset.value=9n;}, TypeError);
  const other = new WebAssembly.Instance(module,linkScalarHostImports(module,grants('host.globals',7n)));
  assert.equal(other.exports.main(),47n);
  assert.equal(guest.exports.main(),42n);
});
test('reject absent, extra, duplicate, mismatched and out-of-range grants', () => {
  const module = new WebAssembly.Module(fixture());
  const g = grants();
  for (const invalid of [g.slice(0,1), [...g,g[0]], [...g,{...g[0],name:'unused'}],
    [g[0],{...g[1],kind:'function',value:()=>2n}], grants('host.globals',2),
    grants('host.globals',1n<<63n)]) {
    assert.throws(()=>linkScalarHostImports(module,invalid),/E_HOST_LINK/);
  }
});
test('no implicit global lookup, even with prototype-shaped names', () => {
  const module = new WebAssembly.Module(fixture(0x7e,0,'__proto__'));
  assert.throws(()=>linkScalarHostImports(module,grants()),/E_HOST_LINK/);
  const imports = linkScalarHostImports(module,grants('__proto__'));
  assert.equal(Object.getPrototypeOf(imports),null);
  assert.equal(Object.getPrototypeOf(imports.__proto__),null);
  assert.equal(new WebAssembly.Instance(module,imports).exports.main(),42n);
});
test('engine rejects mutable imported global when grant is immutable', () => {
  const module = new WebAssembly.Module(fixture(0x7e,1));
  assert.throws(()=>new WebAssembly.Instance(module,linkScalarHostImports(module,grants())),WebAssembly.LinkError);
});
test('runtime-owned globals remain host-side; standard Web APIs available', async () => {
  assert.equal(typeof globalThis.WebAssembly,'object');
  assert.equal(new TextDecoder().decode(new TextEncoder().encode('atto')),'atto');
  assert.equal(typeof globalThis.crypto?.subtle?.digest,'function');
  assert.equal((await globalThis.crypto.subtle.digest('SHA-256',new Uint8Array())).byteLength,32);
  const path = await import('node:path');
  assert.equal(path.posix.join('atto','guest'),'atto/guest');
});
