import test from 'node:test';
import assert from 'node:assert/strict';
import {phase_locked_next,MAX_TIME_NS as M} from '../src/phase-locked-release.mjs';

test('phase-locked latest due selection matches independent enumeration',()=>{
  let cases=0;
  for(let p=1n;p<=16n;p++)for(let last=0n;last<=24n;last++)for(let e=0n;e<=256n;e++){
    let index=last+1n,release=index*p;
    while(release+p<=e){index++;release+=p;}
    assert.deepEqual(phase_locked_next(p,last,e),{
      index,delay_ns:release>e?release-e:0n,skipped:index-last-1n
    });
    cases++;
  }
  assert.equal(cases,102800);
  console.log('PHASE_LOCKED_RELEASE_ENUM_PASS cases='+cases);
});
test('checked signed range and widened BigInt reference',()=>{
  const values=[-(1n<<63n),-1n,0n,1n,2n,3n,M/2n,M/2n+1n,M-2n,M-1n,M];
  let cases=0;
  for(const p of values)for(const l of values)for(const e of values){
    let expected=null;
    if(p>0n&&l>=0n&&e>=0n){
      const index=e/p>l+1n?e/p:l+1n;
      const r=index*p;
      if(index<M&&r<=M)expected={index,delay_ns:r>e?r-e:0n,skipped:index-l-1n};
    }
    assert.deepEqual(phase_locked_next(p,l,e),expected);
    cases++;
  }
  assert.equal(cases,1331);
  for(const bad of [M+1n,1,undefined,null,'1',NaN]){
    assert.equal(phase_locked_next(bad,0n,0n),null);
    assert.equal(phase_locked_next(1n,bad,0n),null);
    assert.equal(phase_locked_next(1n,0n,bad),null);
  }
  assert.equal(phase_locked_next(1n,0n,M),null);
  assert.deepEqual(phase_locked_next(M,0n,0n),{index:1n,delay_ns:M,skipped:0n});
  assert.deepEqual(phase_locked_next(1n,0n,M-1n),{index:M-1n,delay_ns:0n,skipped:M-2n});
  console.log('PHASE_LOCKED_RELEASE_BOUNDARY_PASS cases='+cases);
});
