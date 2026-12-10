import assert from 'node:assert/strict';
import { loadTerminalDrainModule } from './fixtures/terminal-drain-module.mjs';
import { SupervisorStopLedger } from '../src/supervisor-stop-ledger.mjs';
const module = await loadTerminalDrainModule();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const instance = await WebAssembly.instantiate(module);
const make = () => new SupervisorStopLedger({supervisor:'root',group:'workers',capacity:1,terminalDrainInstance:instance});
const table = [[1,-1,-1,-1,-1,-1],[-1,2,5,-1,-1,-1],[-1,-1,-1,3,-1,-1],[-1,-1,-1,-1,4,5],[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]];
let confirmed=0, quarantined=0, retained=0, checks=0;
for(let history=0;history<46656;history++) {
  const ledger=make(), child=ledger.register({actorId:'a',incarnation:1});
  let code=history, phase=0;
  for(let step=0;step<6;step++,code=Math.floor(code/6)) {
    const event=code%6, next=table[phase][event];
    assert.equal(ledger.terminal_drain_event(child,event),next>=0); checks++;
    if(next>=0) phase=next;
    assert.equal(ledger.terminal_drain_phase(child),phase); checks++;
    assert.throws(()=>ledger.reserve_stop(child),/physically finalized/); checks++;
    assert.throws(()=>ledger.register({actorId:'b',incarnation:1}),/capacity/); checks++;
    if(phase!==4) { assert.throws(()=>ledger.assert_physically_finalized(child)); checks++; }
  }
  if(phase===4) {
    confirmed++;
    ledger.assert_physically_finalized(child);
    const ticket=ledger.reserve_stop(child);
    ledger.claim_host_invocation(ticket);
    if(history%2) { ledger.mark_uncertain(ticket); assert.throws(()=>ledger.acknowledge_applied(ticket)); ledger.reconcile_verified_stop(ticket); }
    else { ledger.mark_applied(ticket); ledger.acknowledge_applied(ticket); }
    assert.equal(ledger.snapshot(child).phase,'stopped'); checks++;
    assert.throws(()=>ledger.acknowledge_applied(ticket)); checks++;
    assert.throws(()=>ledger.register({actorId:'a',incarnation:1}),/duplicate/); checks++;
    const replacement=ledger.register({actorId:'a',incarnation:2});
    assert.equal(ledger.terminal_drain_phase(replacement),0); checks++;
    assert.equal(ledger.terminal_drain_event(child,0),false); checks++;
  } else {
    retained++;
    if(phase===5) { quarantined++; assert.equal(ledger.snapshot(child).phase,'quarantined'); checks++; }
    assert.throws(()=>ledger.register({actorId:'a',incarnation:2}),/capacity/); checks++;
  }
}
const a=make(), b=make(), child=a.register({actorId:'same',incarnation:1}), foreign=b.register({actorId:'same',incarnation:1});
assert.throws(()=>a.terminal_drain_event(foreign,0),/foreign/);
assert.throws(()=>a.terminal_drain_event(structuredClone(child),0),/foreign/);
for(const event of [-1,6,NaN,0.5,'0',4294967296]) assert.equal(a.terminal_drain_event(child,event),false);
assert.equal(a.terminal_drain_phase(child),0);
const legacy=new SupervisorStopLedger({supervisor:'root',group:'workers',capacity:1});
const old=legacy.register({actorId:'a',incarnation:1});
assert.throws(()=>legacy.terminal_drain_event(old,0),/not configured/);
legacy.assert_physically_finalized(old);
assert.equal(legacy.snapshot(old).phase,'finalized');
console.log(`PASS STOP_DRAIN_COMPOSITION histories=46656 transitions=279936 checks=${checks} confirmed=${confirmed} quarantined=${quarantined} retained=${retained}`);
