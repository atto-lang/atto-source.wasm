import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const MASK=(1n<<64n)-1n, SIGN=1n<<63n, MIN=-SIGN, MAX=SIGN-1n;
const [mode, path]=process.argv.slice(2);
assert.ok(['baseline','mutant'].includes(mode) && path);
const module=new WebAssembly.Module(readFileSync(path));
assert.deepEqual(WebAssembly.Module.imports(module),[]);
assert.deepEqual(WebAssembly.Module.exports(module).filter(x=>x.kind==='function').map(x=>x.name).sort(),['rational_status','rational_value']);
const {rational_status,rational_value}=new WebAssembly.Instance(module).exports;
let checked=0,digest=0xcbf29ce484222325n,rng=0x8ce7c8c9af01b753n;
const counts=[0,0,0,0];
function oracle(x,n,d) {
  if(!n||!d)return [3,0n];
  const p=x*n;
  if(p%d!==0n)return [1,0n];
  const y=p/d;
  return y<MIN||y>MAX?[2,0n]:[0,y];
}
function mix(v){digest=((digest^(v&MASK))*0x100000001b3n)&MASK;}
function next(){rng=(rng^(rng<<13n))&MASK;rng^=rng>>7n;rng=(rng^(rng<<17n))&MASK;return rng;}
function check(x,n,d){
  const [s,y]=oracle(x,n,d),actual=rational_status(x,n,d),value=rational_value(x,n,d);
  if(actual!==s||value!==y){
    console.log(`WASM_RATIONAL_MISMATCH x=${x} n=${n} d=${d} expected=${s}/${y} observed=${actual}/${value}`);
    process.exit(1);
  }
  checked++;counts[actual]++;
  for(const v of [x,n,d,BigInt(actual),value])mix(v);
}
for(let x=-128n;x<=127n;x++)for(let n=1n;n<=24n;n++)for(let d=1n;d<=24n;d++)check(x,n,d);
const values=[MIN,MIN+1n,-2n,-1n,0n,1n,2n,MAX-1n,MAX],ratios=[0n,1n,2n,3n,SIGN,MASK-1n,MASK];
for(const x of values)for(const n of ratios)for(const d of ratios)check(x,n,d);
for(let i=0;i<100000;i++){const x=BigInt.asIntN(64,next()),n=next(),d=next();check(x,n,d);check(x,n,n);check(x,n,1n);check(x,1n,d);}
assert.equal(mode,'baseline','mutant survived');
assert.equal(checked,547897);
assert.deepEqual(counts,[141631,306091,100058,117]);
assert.equal(digest.toString(16).padStart(16,'0'),'433a8c9067357e93');
console.log(`WASM_RATIONAL_REFERENCE_PASS cases=${checked} counts=${counts.join(',')} digest=${digest.toString(16)} imports=0`);
