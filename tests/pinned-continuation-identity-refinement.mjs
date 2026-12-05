// Actual serial host gate, independent identity model. Not compiled Wasm or broker quiescence evidence.
import assert from 'node:assert/strict';
import {PinnedContinuationGate} from '../src/pinned-continuation-gate.mjs';
const ticket={actorId:1,generation:2,operationId:3};
const wrong={actorId:1,generation:3,operationId:3};
const counts={histories:0,steps:0,accepted:0,denied:0,wrongOwner:0,replay:0,retirements:0,blockedLoans:0,repeatOwner:0,foreign:0};
function run(word) {
  const g=new PinnedContinuationGate(ticket);
  const model={loans:[],terminal:false,ack:false,claim:false,finish:false,retired:false};
  const actual=[];
  for(const op of word){
    const live=model.loans.filter(x=>x.live);
    let expected=false,result;
    if(op<3){
      const owner=op===1?2:1,mode=op===2?'exclusive':'shared';
      expected=!model.terminal&&!live.some(x=>x.mode==='exclusive')&&(mode==='shared'||live.length===0);
      const r=g.acquire(ticket,owner,mode);
      result=r!==null;
      if(expected){
        assert.ok(r);assert.ok(Object.isFrozen(r));assert.ok(!actual.includes(r),'reused opaque receipt');
        if(live.some(x=>x.owner===owner))counts.repeatOwner++;
        actual.push(r);model.loans.push({owner,mode,live:true,id:actual.length-1});
      }
    }else if(op<7){
      const item=op===3||op===6?live[0]:op===4?live.at(-1):model.loans.filter(x=>!x.live).at(-1);
      const owner=item?(op===6?3:item.owner):1;
      expected=!!item&&item.live&&op!==6;
      result=g.release(ticket,owner,item?actual[item.id]:null);
      if(expected)item.live=false;
      if(op===5&&item)counts.replay++;
      if(op===6&&item)counts.wrongOwner++;
    }else if(op===7){
      expected=!model.terminal;result=g.settle(ticket,'success');if(expected)model.terminal=true;
    }else if(op===8){
      expected=model.terminal&&!model.ack;result=g.brokerAcknowledge(ticket);if(expected)model.ack=true;
    }else if(op===9){
      expected=model.ack&&!model.claim;result=g.claimResume(ticket);if(expected)model.claim=true;
    }else if(op===10){
      expected=model.claim&&!model.finish;result=g.finishResume(ticket);if(expected)model.finish=true;
    }else if(op===11){
      expected=model.finish&&!model.retired&&live.length===0;
      result=g.tryRetire(ticket);if(expected){model.retired=true;counts.retirements++;}
      else if(model.finish&&live.length)counts.blockedLoans++;
    }else{
      result=g.release(wrong,live[0]?.owner??1,live[0]?actual[live[0].id]:null);
      counts.foreign++;
    }
    assert.equal(result,expected,'trace '+word.join(',')+' op '+op);
    const retained=model.loans.filter(x=>x.live);
    assert.equal(g.liveReceipts,retained.length);
    assert.deepEqual(g.loanState,{shared:retained.filter(x=>x.mode==='shared').length,exclusive:retained.some(x=>x.mode==='exclusive')});
    assert.equal(g.terminal,model.terminal?'success':null);
    assert.equal(g.retired,model.retired);
    counts.steps++;counts[expected?'accepted':'denied']++;
  }
  counts.histories++;
}
for(let n=0;n<12**5;n++){
  let x=n;const word=[];for(let d=0;d<5;d++){word.push(x%12);x=Math.floor(x/12);}run(word);
}
// Longer witnesses make identity reuse, retained loans and foreign generation nonvacuous.
for(const word of [[0,0,3,5,12,6,7,8,9,10,11,4,11,11],[2,7,8,9,10,11,12,6,3,11,5],[0,3,0,5,12,7,8,9,10,11,3,11]])run(word);
assert.equal(counts.histories,248835);
assert.equal(counts.steps,1244197);
assert.equal(counts.steps,counts.accepted+counts.denied);
assert.deepEqual(counts,{histories:248835,steps:1244197,accepted:382719,denied:861478,wrongOwner:31800,replay:6651,retirements:4,blockedLoans:3,repeatOwner:21137,foreign:3});
for(const key of ['wrongOwner','replay','retirements','blockedLoans','repeatOwner','foreign'])assert.ok(counts[key]>0,key);
console.log('WASM_PINNED_IDENTITY_PASS '+JSON.stringify(counts));
