import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionContext,captureExecutionCallbackContext,deriveExecutionCallbackContext,currentExecutionCallbackContext,runWithExecutionCallbackContext,isExecutionCallbackContext} from '../src/execution-callback-context.mjs';
const MAX=(1n<<64n)-1n;
const fields=['runtimeDomain','execution','dispatch','generation','parentExecution','continuation'];
const origin={runtimeDomain:1n,execution:2n,dispatch:3n,generation:4n,parentExecution:0n,continuation:0n};
const callback=()=>captureExecutionCallbackContext(createExecutionContext(origin),'IO');
test('all provenance identities are bounded unsigned 64-bit values',()=>{
 for(const field of fields){
  for(const value of [MAX+1n,1n<<4096n,-1n,1,'1']){
   assert.throws(()=>createExecutionContext({...origin,[field]:value}),/bigint within u64/);
   assert.equal(isExecutionCallbackContext({...callback(),[field]:value}),false);
  }
  const v=createExecutionContext({...origin,[field]:MAX});
  assert.equal(captureExecutionCallbackContext(v,'IO')[field],MAX);
 }
 for(const field of fields.slice(0,4))assert.throws(()=>createExecutionContext({...origin,[field]:0n}));
});
test('trace elision boundary is exact and exhaustion fails before publication',()=>{
 const foreign={...callback(),traceBoundaries:Array(8).fill('IO'),traceElided:MAX-1n};
 const last=deriveExecutionCallbackContext(foreign,'TIMER');
 assert.equal(last.traceElided,MAX);assert.equal(last.traceBoundaries.length,8);
 assert.equal(foreign.traceElided,MAX-1n);assert.equal(isExecutionCallbackContext(last),true);
 assert.throws(()=>deriveExecutionCallbackContext(last,'IO'),/counter exhausted/);
 assert.equal(last.traceElided,MAX);assert.equal(last.boundary,'TIMER');
 assert.equal(isExecutionCallbackContext({...foreign,traceElided:MAX+1n}),false);
 assert.equal(isExecutionCallbackContext({...foreign,traceElided:1n<<4096n}),false);
 runWithExecutionCallbackContext(last,()=>{
  assert.throws(()=>deriveExecutionCallbackContext(last,'IO'),RangeError);
  assert.equal(currentExecutionCallbackContext(),last);
 });
 assert.equal(currentExecutionCallbackContext(),null);
});
test('large trace length rejected before indexed getters are invoked',()=>{
 let calls=0;const trace=Array(100000);
 Object.defineProperty(trace,'0',{get(){calls++;return 'IO'}});
 assert.equal(isExecutionCallbackContext({...callback(),traceBoundaries:trace}),false);
 assert.equal(calls,0);
});
