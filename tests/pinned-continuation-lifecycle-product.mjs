// Actual host ledger projection; not compiled Wasm, broker or physical memory proof.
import assert from 'node:assert/strict';
import {PinnedContinuationGate} from '../src/pinned-continuation-gate.mjs';
const ticket={actorId:1,generation:2,operationId:3};
const alphabet=12, depth=5;
let histories=0,operations=0,denials=0,retirements=0,blockedLoans=0,terminalAbsorptions=0;
function run(word){
  const g=new PinnedContinuationGate(ticket);
  let terminal=null,ack=false,claimed=false,finished=false,retired=false;
  const modes=[null,null],receipts=[null,null];
  for(const op of word){
    let ok,actual;
    if(op<2){
      const t=op===0?'success':'cancelled';
      ok=terminal===null&&!retired;
      if(ok)terminal=t;else terminalAbsorptions++;
      actual=g.settle(ticket,t);
    }else if(op===2){ok=terminal!==null&&!ack;if(ok)ack=true;actual=g.brokerAcknowledge(ticket);}
    else if(op===3){ok=ack&&!claimed;if(ok)claimed=true;actual=g.claimResume(ticket);}
    else if(op===4){ok=claimed&&!finished;if(ok)finished=true;actual=g.finishResume(ticket);}
    else if(op===5){ok=!retired&&ack&&finished&&modes.every(x=>x===null);if(ok){retired=true;retirements++;}else if(ack&&finished&&modes.some(Boolean))blockedLoans++;actual=g.tryRetire(ticket);}
    else if(op<10){
      const i=(op-6)%2,mode=op<8?'shared':'exclusive';
      // Never overwrite a live receipt in the test harness.
      if(modes[i]!==null){continue;}
      ok=terminal===null&&!retired&&!modes.includes('exclusive')&&(mode==='shared'||modes.every(x=>x===null));
      const r=g.acquire(ticket,i+1,mode);actual=r!==null;
      if(ok){modes[i]=mode;receipts[i]=r;}
    }else{
      const i=op-10;ok=modes[i]!==null;actual=g.release(ticket,i+1,receipts[i]);
      if(ok)modes[i]=null;
    }
    assert.equal(actual,ok,'operation '+op);
    if(!ok)denials++;
    operations++;
    assert.equal(g.terminal,terminal);
    assert.equal(g.retired,retired);
    assert.equal(g.liveReceipts,modes.filter(Boolean).length);
    assert.deepEqual(g.loanState,{shared:modes.filter(x=>x==='shared').length,exclusive:modes.includes('exclusive')});
  }
  histories++;
}
for(let n=0;n<alphabet**depth;n++){
  let word=[],k=n;for(let i=0;i<depth;i++){word.push(k%alphabet);k=Math.floor(k/alphabet);}run(word);
}
// Explicit longer traces make the retained-loan retirement denial nonvacuous.
for(const mode of [6,8])run([mode,0,2,3,4,5,10,5,5,1]);
run([6,7,0,2,3,4,5,10,5,11,5]);
assert.equal(histories,248835);
assert.ok(denials&&retirements&&blockedLoans&&terminalAbsorptions);
console.log('WASM_PINNED_PRODUCT_PASS '+JSON.stringify({histories,operations,denials,retirements,blockedLoans,terminalAbsorptions}));
