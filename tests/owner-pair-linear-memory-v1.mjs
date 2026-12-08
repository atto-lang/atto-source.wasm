import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const path = process.argv[2];
assert.ok(path, 'exact compiled witness required');
const module = await WebAssembly.compile(readFileSync(path));
assert.deepEqual(WebAssembly.Module.imports(module), []);
assert.deepEqual(WebAssembly.Module.exports(module).map(e=>e.name).sort(),
  ['append','close','init','read','write']);
const a = (await WebAssembly.instantiate(module)).exports;
const b = (await WebAssembly.instantiate(module)).exports;
let denies = 0;
const deny = f => { assert.throws(f, WebAssembly.RuntimeError); denies++; };
deny(()=>a.append(1n,1n,0,11n,12n));
deny(()=>a.init(0n,2));
deny(()=>a.init(1n,0));
deny(()=>a.init(1n,257));
a.init(1n,256); b.init(2n,256);
deny(()=>a.init(3n,256));
deny(()=>a.append(2n,1n,0,11n,12n));
deny(()=>a.append(1n,1n,1,11n,12n));
deny(()=>a.read(1n,1n,0,0));
let epoch=1n;
let other=1n;
for(let row=0;row<256;row++){
  const old=epoch;
  epoch=a.append(1n,epoch,row,BigInt(row),-BigInt(row));
  other=b.append(2n,other,row,99n,100n);
  assert.equal(epoch,BigInt(row+2));
  deny(()=>a.read(1n,old,row,0));
  deny(()=>a.read(2n,epoch,row,0));
  deny(()=>a.write(1n,epoch,row,1,42n));
  deny(()=>a.read(1n,epoch,row,2));
  deny(()=>a.read(1n,epoch,-1,0));
  assert.equal(a.read(1n,epoch,row,0),BigInt(row));
  assert.equal(a.read(1n,epoch,row,1),-BigInt(row));
  a.write(1n,epoch,row,0,42n);
  assert.equal(a.read(1n,epoch,row,0),42n);
  assert.equal(b.read(2n,other,row,0),99n);
}
deny(()=>a.append(1n,epoch,256,1n,2n));
deny(()=>a.read(1n,epoch,256,0));
for(let row=0;row<256;row++){
  assert.equal(a.read(1n,epoch,row,0),42n);
  assert.equal(a.read(1n,epoch,row,1),-BigInt(row));
}
a.close(1n,epoch);
deny(()=>a.read(1n,epoch,0,0));
deny(()=>a.write(1n,epoch,0,0,1n));
deny(()=>a.append(1n,epoch,0,1n,2n));
deny(()=>a.init(3n,256));
assert.equal(b.read(2n,other,0,0),99n);
assert.equal(denies,1294);
console.log('WASM_OWNER_LINEAR_MEMORY_PASS rows=512 denied=1294 same_owner=true private_memory=true');
