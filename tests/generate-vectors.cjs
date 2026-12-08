'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const crypto=require('node:crypto');
const bytes=fs.readFileSync(__dirname+'/perf-policy-guarded-sampling-reference.cjs');
assert.equal(crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex'),'12501e6fb602e2c3ae9baa326e608aa4fc712650');
const ctx={require,process,console:{log:(...a)=>console.error(...a)}};vm.createContext(ctx);vm.runInContext(bytes.toString()+'\nthis.sampleRef=sample;',ctx);
const max=(1n<<63n)-1n,min=-(1n<<63n);let count=0,buffer='';
function check(k,n){const valid=k>=0n&&n>=1n&&n<=65536n;const want=valid&&k%n===0n;assert.equal(ctx.sampleRef(k,n),Number(want));buffer+=`${k} ${n} ${Number(want)}\n`;count++;if(buffer.length>65536){fs.writeSync(1,buffer);buffer='';}}
for(let n=1n;n<=65536n;n++){
  const high=max-max%n;for(const k of new Set([0n,1n,n-1n,n,n+1n,2n*n-1n,2n*n,2n*n+1n,high-1n,high,high+1n,max]))if(k>=0n&&k<=max)check(k,n);
  check(-1n,n);
}
for(const k of [min,-1n,0n,1n,max])for(const n of [min,-1n,0n,65537n,max])check(k,n);
if(buffer)fs.writeSync(1,buffer);console.error('reference vector count='+count);
