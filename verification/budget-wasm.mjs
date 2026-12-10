import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]));
const w=instance.exports, u=x=>BigInt.asUintN(64,x);
let cases=0;
function check(a,c,n){const ok=a+n<=c;assert.equal(w.admit(a,c,n),+ok);assert.equal(u(w.reserve(a,c,n)),ok?a+n:a);cases++;}
for(let a=0n;a<64n;a++)for(let c=0n;c<64n;c++)for(let n=0n;n<64n;n++)check(a,c,n);
const v=[0n,1n,2n,4294967294n,4294967295n,4294967296n,(1n<<63n)-1n,(1n<<64n)-2n,(1n<<64n)-1n];
for(const a of v)for(const b of v)for(const c of v){check(a,b,c);for(const n of v){const ok=n<=a&&b+n<=c;assert.equal(w.move_ok(a,b,c,n),+ok);const x=u(w.move_from(a,b,c,n)),y=u(w.move_to(a,b,c,n));assert.equal(x,ok?a-n:a);assert.equal(y,ok?b+n:b);assert.equal(x+y,a+b);cases++;}}
assert.equal(cases,269434);
console.log(`PASS wasm cases=${cases}`);
