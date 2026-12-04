import test from 'node:test';
import assert from 'node:assert/strict';

// Minimal independent WebAssembly reference module: (i64,i64)->i64, i64.div_s.
// This is an engine reference, NOT Atto-generated code or typed error ABI.
const bytes = Uint8Array.from([
  0,97,115,109,1,0,0,0,
  1,7,1,0x60,2,0x7e,0x7e,1,0x7e,
  3,2,1,0,
  7,7,1,3,100,105,118,0,0,
  10,9,1,7,0,0x20,0,0x20,1,0x7f,0x0b
]);
const {div} = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
const MIN = -(1n << 63n), MAX = (1n << 63n)-1n;
function reference(a,b) {
  if (b === 0n) return {status:'zero'};
  if (a === MIN && b === -1n) return {status:'overflow'};
  const abs = x => x < 0n ? -x : x;
  const q = abs(a)/abs(b);
  return {status:'ok', value:(a<0n)!==(b<0n)?-q:q};
}
function check(a,b) {
  const expected=reference(a,b);
  if(expected.status!=='ok') {
    assert.throws(()=>div(a,b), WebAssembly.RuntimeError);
    return;
  }
  const got=div(a,b);
  assert.equal(got,expected.value);
  const remainder=a-got*b;
  assert.ok((remainder<0n?-remainder:remainder)<(b<0n?-b:b));
  assert.ok(remainder===0n || (remainder<0n)===(a<0n));
}
test('all signed 8-bit operand pairs in i64 Wasm division',()=>{
  for(let a=-128n;a<=127n;a++) for(let b=-128n;b<=127n;b++) check(a,b);
});
test('signed i64 boundaries and deterministic sample',()=>{
  const edges=[MIN,MIN+1n,-2n,-1n,0n,1n,2n,MAX-1n,MAX];
  for(const a of edges)for(const b of edges)check(a,b);
  let s=0x4d595df4d0f33173n;
  function next(){s=BigInt.asUintN(64,s*6364136223846793005n+1442695040888963407n);return BigInt.asIntN(64,s);}
  for(let i=0;i<4096;i++)check(next(),next());
});

test('stratified full-width sign and parity combinations',()=>{
  let state=0x9e3779b97f4a7c15n;
  function next(){
    state=BigInt.asUintN(64,state^(state<<13n));
    state^=state>>7n;
    state=BigInt.asUintN(64,state^(state<<17n));
    return state;
  }
  function operand(negative,odd){
    return BigInt.asIntN(64,(next()&0x7ffffffffffffffen)|(negative?1n<<63n:0n)|BigInt(odd));
  }
  for(const sa of [false,true])for(const sb of [false,true])
    for(const pa of [0,1])for(const pb of [0,1])
      for(let i=0;i<256;i++){
        const a=operand(sa,pa),b=operand(sb,pb);
        assert.equal(a<0n,sa);assert.equal(b<0n,sb);
        assert.equal(a&1n,BigInt(pa));assert.equal(b&1n,BigInt(pb));
        check(a,b);
      }
});
