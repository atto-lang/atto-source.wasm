'use strict';
// Independent engine-reference coverage: every admitted divisor, near both
// small and maximum signed-i64 multiples. Not compiled Atto source.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const crypto=require('node:crypto');
const file=fs.readFileSync(__dirname+'/perf-policy-guarded-sampling-reference.cjs');
const blob=crypto.createHash('sha1').update(`blob ${file.length}\0`).update(file).digest('hex');
assert.equal(blob,'12501e6fb602e2c3ae9baa326e608aa4fc712650');
// Reuse the pinned synthetic guest and run its original checks first.
const ctx={require,console,process};
vm.createContext(ctx);
vm.runInContext(file.toString()+'\nthis.sampleRef=sample;',ctx);
const sample=ctx.sampleRef;
const max=(1n<<63n)-1n;
let total=0,yes=0,no=0,invalid=0;
for(let n=1n;n<=65536n;n++){
  const high=max-max%n;
  const keys=new Set([0n,1n,n-1n,n,n+1n,2n*n-1n,2n*n,2n*n+1n,high-1n,high,high+1n,max]);
  for(const k of keys){
    if(k<0n||k>max)continue;
    const want=k%n===0n;
    assert.equal(sample(k,n),Number(want));
    total++;if(want)yes++;else no++;
  }
  assert.equal(sample(-1n,n),0);invalid++;total++;
}
console.log(JSON.stringify({divisors:65536,total,yes,no,invalid,failures:0}));
