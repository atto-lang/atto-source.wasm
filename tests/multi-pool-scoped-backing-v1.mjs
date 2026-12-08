import assert from 'node:assert/strict';
import {createScopedBackingBank} from '../src/multi-pool-scoped-backing-v1.mjs';
let cases=0,admitted=0,denied=0,reuses=0;
for(const mode of ['array-buffer','linear-memory']){
 let count=0,yes=0,no=0,reuse=0;
 for(let mask=1;mask<8;mask++)for(let a=0;a<=3;a++)for(let b=0;b<=3;b++)for(let c=0;c<=3;c++){
  const bank=createScopedBackingBank([3,3,3],2,mode);
  const req=[a,b,c].map((n,p)=>mask&(1<<p)?n:null);
  const other=createScopedBackingBank([3,3,3],2,mode);
  const peer=bank.reserve([1,1,1]);assert(peer);
  const foreign=other.reserve([1,1,1]);assert(foreign);
  for(let p=0;p<3;p++)bank.write(peer,p,0,231);
  const expected=req.map(x=>BigInt((x??0)+1));
  const ok=expected.every(x=>x<=3n);
  const r=bank.reserve(req);assert.equal(r!==null,ok);
  if(ok){
   yes++;assert.deepEqual(bank.snapshot(),expected);
   for(let p=0;p<3;p++){
    const n=req[p]??0;
    if(n>0){assert.equal(bank.read(r,p,0),0);bank.write(r,p,n-1,199);assert.equal(bank.read(r,p,n-1),199);}
    assert.throws(()=>bank.read(r,p,n),RangeError);
    assert.equal(bank.read(peer,p,0),231);
   }
   assert.equal(bank.reserve([0,null,null]),null);
   assert.equal(bank.release(foreign),false);
   assert(bank.release(r));assert.equal(bank.release(r),false);
   assert.throws(()=>bank.read(r,0,0),RangeError);
   const next=bank.reserve(req);assert(next);assert.notEqual(next,r);
   for(let p=0;p<3;p++)for(let j=0;j<(req[p]??0);j++)assert.equal(bank.read(next,p,j),0);
   assert(bank.release(next));reuse++;
  }else no++;
  assert.deepEqual(bank.snapshot(),[1n,1n,1n]);
  assert(bank.release(peer));assert(other.release(foreign));
  assert(bank.isDrained());assert.deepEqual(bank.snapshot(),[0n,0n,0n]);count++;
 }
 const bank=createScopedBackingBank([8,8],2,mode);
 const fixed=bank.backingBytes();assert.equal(fixed,mode==='linear-memory'?65536:32);
 const r=bank.reserve([8,8]);assert(r);
 assert.throws(()=>bank.write(r,0,0,{valueOf(){throw new Error('coercion');}}),RangeError);
 assert.equal(bank.reserve([1,null]),null);
 assert.equal(bank.reserve([null,null]),null);
 assert.equal(bank.reserve([-1,0]),null);
 assert.equal(bank.reserve([0,1.5]),null);
 assert.equal(bank.reserve([9,0]),null);
 const accessor=[null,null];Object.defineProperty(accessor,0,{get(){bank.close();return 0;}});
 assert.equal(bank.reserve(accessor),null);assert(bank.release(r));assert(bank.isDrained());assert.equal(bank.reserve([0,0]),null);
 assert.equal(bank.backingBytes(),fixed);
 const staged=createScopedBackingBank([1],2,mode);let inner;
 const request=[0];Object.defineProperty(request,0,{get(){inner=staged.reserve([1]);return 1;}});
 assert.equal(staged.reserve(request),null);assert(inner);assert.deepEqual(staged.snapshot(),[1n]);assert(staged.release(inner));
 assert.throws(()=>createScopedBackingBank([16777216],2,mode),RangeError);
 const plateau=createScopedBackingBank([32,16],2,mode),before=plateau.backingBytes();
 for(let i=0;i<10000;i++){
  const token=plateau.reserve([32,16]);assert(token);assert.equal(plateau.read(token,0,31),0);plateau.write(token,0,31,255);assert(plateau.release(token));
 }
 assert.equal(plateau.backingBytes(),before);assert(plateau.isDrained());
 console.log('SCOPED_BANK_PASS mode='+mode+' cases='+count+' admitted='+yes+' denied='+no+' reuse='+reuse+' plateau=10000');
 cases+=count;admitted+=yes;denied+=no;reuses+=reuse;
}
assert.equal(cases,896);assert.equal(admitted,558);assert.equal(denied,338);assert.equal(reuses,558);
