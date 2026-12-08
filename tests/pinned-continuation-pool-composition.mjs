// Actual host ledgers composed by a test-only trusted adapter.
// Not compiled Wasm, integrated scheduler, or physical broker attestation.
import assert from 'node:assert/strict';
import {PinnedContinuationGate} from '../src/pinned-continuation-gate.mjs';
import {createMultiPoolReservationLedger as make} from '../src/multi-pool-reservation-ledger-v1.mjs';
const MAX=(1n<<64n)-1n;
const costs=[[MAX-1n,2n],[1n,MAX-2n]];
const plans=[
  ['settle','ack','claim','finish','retire'],
  ['shared','settle','ack','claim','finish','blocked','release','retire'],
  ['exclusive','settle','ack','claim','finish','blocked','release','retire'],
  ['shared','settle','ack','claim','finish','blocked','blocked'],
];
function* orders(a,b,prefix=[]){
  if(!a&&!b){yield prefix;return;}
  if(a)yield* orders(a-1,b,[...prefix,0]);
  if(b)yield* orders(a,b-1,[...prefix,1]);
}
let histories=0,steps=0,blocked=0,refunds=0,retained=0;
for(const a of plans)for(const b of plans)for(const order of orders(a.length,b.length)){
  const plans=[a,b],index=[0,0],held=[true,true],loans=[null,null];
  const ledger=make([MAX,MAX],3);
  const tickets=[{actorId:1,generation:1,operationId:1},{actorId:2,generation:1,operationId:1}];
  const gates=tickets.map(t=>new PinnedContinuationGate(t));
  const receipts=costs.map(v=>ledger.reserve(v));
  assert(receipts[0]&&receipts[1]&&receipts[0]!==receipts[1]);
  const expect=()=>assert.deepEqual(ledger.snapshot(),[0,1].map(k=>costs.reduce((sum,v,i)=>sum+(held[i]?v[k]:0n),0n)));
  expect();
  for(const i of order){
    const g=gates[i],t=tickets[i],op=plans[i][index[i]++];
    const peer=gates[1-i],before=[peer.terminal,peer.retired,peer.liveReceipts,peer.loanState];
    switch(op){
      case 'shared':case 'exclusive':loans[i]=g.acquire(t,1,op);assert.ok(loans[i]);break;
      case 'settle':assert.equal(g.settle(t,'cancelled'),true);break;
      case 'ack':assert.equal(g.brokerAcknowledge(t),true);break;
      case 'claim':assert.equal(g.claimResume(t),true);break;
      case 'finish':assert.equal(g.finishResume(t),true);break;
      case 'blocked':assert.equal(g.tryRetire(t),false);blocked++;break;
      case 'release':assert.equal(g.release(t,1,loans[i]),true);break;
      case 'retire':
        assert.equal(g.tryRetire(t),true);
        // Trusted test adapter forwards exactly one physical-reclaim acknowledgment.
        assert.equal(ledger.acknowledgeReclaim(receipts[i]),true);
        assert.equal(ledger.acknowledgeReclaim(receipts[i]),false);
        held[i]=false;refunds++;break;
      default:assert.fail(op);
    }
    assert.deepEqual([peer.terminal,peer.retired,peer.liveReceipts,peer.loanState],before,'peer gate changed');
    assert.equal(g.retired,!held[i]);
    expect();
    const snapshot=ledger.snapshot();
    for(let k=0;k<2;k++){
      const req=[null,null];req[k]=1n;
      const probe=ledger.reserve(req);
      assert.equal(probe!==null,snapshot[k]!==MAX,'unsigned capacity probe');
      if(probe){assert(ledger.acknowledgeReclaim(probe));assert(!ledger.acknowledgeReclaim(probe));}
      expect();
    }
    steps++;
  }
  assert.deepEqual(index,plans.map(p=>p.length));
  assert.deepEqual(held,plans.map(p=>p.at(-1)!=='retire'));
  retained+=held.filter(Boolean).length;
  histories++;
}
assert.equal(histories,87636);assert.equal(steps,1346280);
assert.deepEqual({blocked,refunds,retained},{blocked:202224,refunds:141084,retained:34188});
console.log('WASM_CONTINUATION_POOL_PASS '+JSON.stringify({histories,steps,capacityProbes:steps*2,blocked,refunds,retained}));
