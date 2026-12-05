// Actual host ledger, not allocator or guest proof. Shared 64-pool/8-slot scenario.
import assert from 'node:assert/strict';
import {createMultiPoolReservationLedger as make} from '../src/multi-pool-reservation-ledger-v1.mjs';
const MAX=(1n<<64n)-1n, cap=Array.from({length:64},(_,i)=>[0n,1n,17n,MAX][i%4]);
let checks=0, admits=0, denials=0, releases=0, rejected=0;
for(let round=0;round<256;round++){
 const ledger=make(cap,8),peer=make(cap,8),active=new Map(),old=[],fresh=[];
 const request=(p,q,zero=false)=>{const r=Array(64).fill(null);r[p]=zero?0n:cap[p];r[q]=zero?0n:cap[q];return r};
 const check=()=>{const expected=Array(64).fill(0n);for(const r of active.values())for(let p=0;p<64;p++)expected[p]+=r[p]??0n;assert.deepEqual(ledger.snapshot(),expected);assert.deepEqual(peer.snapshot(),Array(64).fill(0n));checks++};
 const admit=r=>{const h=ledger.reserve(r);assert(h);active.set(h,r);admits++;check();return h};
 const deny=r=>{assert.equal(ledger.reserve(r),null);denials++;check()};
 const release=h=>{assert(active.has(h));assert.equal(ledger.acknowledgeReclaim(h),true);active.delete(h);releases++;check()};
 const reject=(l,h)=>{assert.equal(l.acknowledgeReclaim(h),false);rejected++;check()};
 const bad=request(1,0,true);bad[0]=1n;deny(bad);
 const probe=admit(request(3,35));deny(request(3,36));release(probe);
 for(let i=0;i<8;i++){const p=(round*7+i*5)%64;old.push(admit(request(p,(p+32)%64)))}
 deny(request(0,32,true));
 for(let i=0;i<8;i++)reject(peer,old[i]);
 for(let i=0;i<8;i+=2)release(old[i]);
 for(let i=0;i<8;i+=2){const p=(round*7+i*5)%64;fresh.push(admit(request(p,(p+32)%64,i%4===0)));reject(ledger,old[i])}
 deny(request(0,32,true));
 for(let i=7;i>=1;i-=2)release(old[i]);
 for(let i=fresh.length-1;i>=0;i--)release(fresh[i]);
 for(const h of [...old,...fresh])reject(ledger,h);
 assert.equal(active.size,0);check();
}
assert.deepEqual({checks,admits,denials,releases,rejected},{checks:14080,admits:3328,denials:1024,releases:3328,rejected:6144});
console.log('WIDE_LEDGER_PARITY_PASS',JSON.stringify({checks,admits,denials,releases,rejected}));
