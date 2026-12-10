import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { instance } = await WebAssembly.instantiate(readFileSync(process.argv[2]), {});
const { reset, read_output, combine } = instance.exports;
const lo = -(1n << 63n), hi = (1n << 63n) - 1n;
const domain = [lo, lo/3n-1n, lo/3n, -42n, -1n, 0n, 1n, 7n, 42n, hi/3n, hi/3n+1n, hi];
const sentinel = 0x123456789abcdefn;
let valid = 0, overflow = 0;
function inRange(v) { return v >= lo && v <= hi; }
function check(a,b) {
    const p = a*3n, s = p+b, expected = inRange(p) && inRange(s);
    reset(sentinel);
    assert.equal(combine(a,b), Number(expected));
    assert.equal(read_output(), expected ? s : sentinel);
    if (expected) valid++; else overflow++;
}
for (const a of domain) for (const b of domain) check(a,b);
assert.deepEqual([valid,overflow],[82,62]);
console.log(`SHARED_BOUNDARY_PASS valid=${valid} overflow=${overflow}`);
for (let a=-32768n; a<=32767n; a++) for (const b of domain) check(a,b);
assert.deepEqual([valid,overflow],[720979,65597]);
assert.equal(combine(11n,9n),1);
assert.equal(read_output(),42n);
console.log(`WASM_REFERENCE_PASS total=${valid+overflow} valid=${valid} overflow=${overflow} result=42`);
