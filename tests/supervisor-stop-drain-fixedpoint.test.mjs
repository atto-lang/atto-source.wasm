import assert from 'node:assert/strict';
import { loadTerminalDrainModule } from './fixtures/terminal-drain-module.mjs';
import { SupervisorStopLedger } from '../src/supervisor-stop-ledger.mjs';
const module = await loadTerminalDrainModule();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const instance = await WebAssembly.instantiate(module);
// 0..5 drain phases; 6 finalized, 7 reserved, 8 invoked, 9 applied,
// 10 uncertain, 11 acknowledged. One shared STOP ticket at a time.
const table = [[1,-1,-1,-1,-1,-1],[-1,2,5,-1,-1,-1],[-1,-1,-1,3,-1,-1],[-1,-1,-1,-1,4,5],[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]];
const make = () => {
  const ledger = new SupervisorStopLedger({supervisor:'root',group:'workers',capacity:2,terminalDrainInstance:instance});
  return {ledger, children:['a','b'].map(actorId=>ledger.register({actorId,incarnation:1})), tickets:[null,null]};
};
function predict(state, child, event) {
  const own=state[child], other=state[1-child];
  if(event<6) return own<6 ? table[own][event] : -1;
  if(event===6 && own===4) return 6;
  if(event===7 && own===6 && !(other>=7 && other<=10)) return 7;
  if(event===8 && own===7) return 8;
  if(event===9 && own===8) return 9;
  if(event===10 && (own===8 || own===10)) return 10;
  if(event===11 && own===9) return 11;
  if(event===12 && (own===9 || own===10)) return 11;
  return -1;
}
function apply(ctx, child, event) {
  const {ledger,children,tickets}=ctx, actor=children[child], ticket=tickets[child];
  try {
    if(event<6) return ledger.terminal_drain_event(actor,event);
    switch(event) {
      case 6: ledger.assert_physically_finalized(actor); break;
      case 7: tickets[child]=ledger.reserve_stop(actor); break;
      case 8: ledger.claim_host_invocation(ticket); break;
      case 9: ledger.mark_applied(ticket); break;
      case 10: ledger.mark_uncertain(ticket); break;
      case 11: ledger.acknowledge_applied(ticket); break;
      case 12: ledger.reconcile_verified_stop(ticket); break;
      default: throw new Error('invalid test event');
    }
    return true;
  } catch(error) { if(!(error instanceof Error)) throw error; return false; }
}
function checkState(ctx,state) {
  for(let i=0;i<2;i++) {
    const s=state[i], phase=s===5?'quarantined':s<6?'active':s===6?'finalized':s===11?'stopped':'stopping';
    assert.equal(ctx.ledger.snapshot(ctx.children[i]).phase,phase);
    assert.equal(ctx.ledger.terminal_drain_phase(ctx.children[i]),s<6?s:4);
    if(s>=7 && s<=10) assert.equal(ctx.ledger.receipt(ctx.tickets[i]),s===9?'applied':s===10?'uncertain':'pending');
  }
  assert.ok(state.filter(s=>s>=7 && s<=10).length<=1);
}
function replay(path) { const ctx=make(); for(const [i,e] of path) assert.equal(apply(ctx,i,e),true); return ctx; }
const queue=[{state:[0,0],path:[]}], seen=new Set(); let edges=0, accepted=0, rejected=0, refunds=0;
while(queue.length) {
  const {state,path}=queue.pop(), key=state.join(':');
  if(seen.has(key)) continue;
  seen.add(key);
  const probe=replay(path); checkState(probe,state);
  const free=state.filter(s=>s===11).length;
  for(let i=0;i<free;i++) probe.ledger.register({actorId:'replacement-'+i,incarnation:1});
  assert.throws(()=>probe.ledger.register({actorId:'overflow',incarnation:1}),/capacity/);
  refunds+=free;
  for(let child=0;child<2;child++) for(let event=0;event<13;event++) {
    const ctx=replay(path), target=predict(state,child,event), next=state.slice();
    assert.equal(apply(ctx,child,event),target>=0);
    if(target>=0) { next[child]=target; accepted++; queue.push({state:next,path:[...path,[child,event]]}); }
    else rejected++;
    checkState(ctx,next); edges++;
  }
}
console.log(`PASS STOP_DRAIN_FIXEDPOINT states=${seen.size} edges=${edges} accepted=${accepted} rejected=${rejected} refund_probes=${refunds}`);
