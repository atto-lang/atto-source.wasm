import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {instance:{exports:g}}=await WebAssembly.instantiate(readFileSync(new URL('compact_guard.wasm',import.meta.url)));
const v=[0n,1n,2n,(1n<<63n)-1n,1n<<63n,(1n<<64n)-2n,(1n<<64n)-1n];let n=0;
for(const a of v)for(const b of v)for(const c of v)for(const d of v)for(let f=0;f<64;f++){
  const expected=Number(f<32&&(f&15)===15&&b>=a&&c<=d&&(b>a||(f&16)!==0));
  assert.equal(g.compact_ok(a,b,c,d,f),expected);n++;
}
console.log('WASM_COMPACT_GUARD_PASS checks='+n);
