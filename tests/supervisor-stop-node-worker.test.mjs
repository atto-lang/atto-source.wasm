import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTerminalDrainModule } from './fixtures/terminal-drain-module.mjs';
import {Worker} from 'node:worker_threads';
import {NodeWorkerStopHost} from '../src/node-worker-stop-lifecycle.mjs';

const module = await loadTerminalDrainModule();
assert.deepEqual(WebAssembly.Module.imports(module), []);
const instance = await WebAssembly.instantiate(module);
const make = (capacity = 1) => new NodeWorkerStopHost({
  supervisor:'root', group:'workers', capacity, terminalDrainInstance:instance
});
const worker = () => new Worker('setInterval(() => {}, 1000)', {eval: true});

test('actual Node Worker exit plus verified registered cleanup precede STOP refund', async () => {
  const host = make();
  const live = worker();
  let released = false;
  let cancelled = false;
  const child = host.register_worker({
    actorId:'a', incarnation:1, worker:live,
    resources:[{
      close_async:async () => { released = true; },
      verify_closed:() => released
    }]
  });
  assert.throws(()=>host.ledger.assert_physically_finalized(child),/receipt required/);
  assert.throws(()=>host.ledger.confirm_physical_reclamation(child,{}),/drain/);
  await host.drain_and_finalize(child,{cancel_pending:async()=>{ cancelled = true; }});
  assert.equal(cancelled,true);
  assert.equal(released,true);
  assert.equal(live.threadId,-1);
  assert.equal(host.ledger.snapshot(child).phase,'finalized');
  assert.throws(()=>host.ledger.confirm_physical_reclamation(child,{}));
  const overflowWorker = worker();
  assert.throws(()=>host.register_worker({
    actorId:'b',incarnation:1,worker:overflowWorker
  }),/capacity/);
  await overflowWorker.terminate();
  const ticket = host.ledger.reserve_stop(child);
  host.ledger.claim_host_invocation(ticket);
  host.ledger.mark_applied(ticket);
  assert.throws(()=>host.ledger.acknowledge_applied({}),/foreign/);
  host.ledger.acknowledge_applied(ticket);
  assert.equal(host.ledger.snapshot(child).phase,'stopped');
  const replacement=worker();
  const next=host.register_worker({actorId:'a',incarnation:2,worker:replacement});
  assert.equal(host.ledger.snapshot(next).incarnation,2);
  await replacement.terminate();
});

test('cancellation failure quarantines while worker remains unfinalized', async () => {
  const host=make(), live=worker();
  const child=host.register_worker({actorId:'cancel',incarnation:1,worker:live});
  await assert.rejects(host.drain_and_finalize(child,{
    cancel_pending:async()=>{throw Error('cancel failed');}
  }),/cancel failed/);
  assert.equal(host.ledger.snapshot(child).phase,'quarantined');
  assert.throws(()=>host.ledger.reserve_stop(child),/physically finalized/);
  assert.throws(()=>host.ledger.register({actorId:'other',incarnation:1}),/capacity/);
  await live.terminate();
});

test('failed resource verification quarantines after actual worker exit', async () => {
  const host=make(), live=worker();
  const child=host.register_worker({
    actorId:'cleanup',incarnation:1,worker:live,
    resources:[{close_async:async()=>{},verify_closed:()=>false}]
  });
  await assert.rejects(host.drain_and_finalize(child,{
    cancel_pending:async()=>{}
  }),/resource release not confirmed/);
  assert.equal(live.threadId,-1);
  assert.equal(host.ledger.snapshot(child).phase,'quarantined');
  assert.throws(()=>host.ledger.reserve_stop(child),/physically finalized/);
  assert.throws(()=>host.ledger.register({actorId:'other',incarnation:1}),/capacity/);
});

test('same physical Node Worker cannot be registered by another supervisor', async () => {
  const first=make(), second=make(), live=worker();
  first.register_worker({actorId:'a',incarnation:1,worker:live});
  assert.throws(()=>second.register_worker({actorId:'a',incarnation:1,worker:live}),/exclusively owned/);
  await live.terminate();
});

test('concurrent finalization is single-flight and uncertain STOP keeps capacity', async () => {
  const host=make(), live=worker(), child=host.register_worker({actorId:'single',incarnation:1,worker:live});
  let finish;
  const gate=new Promise(resolve=>{finish=resolve;});
  const first=host.drain_and_finalize(child,{cancel_pending:()=>gate});
  await assert.rejects(host.drain_and_finalize(child,{cancel_pending:async()=>{}}),/already claimed/);
  finish();
  await first;
  const ticket=host.ledger.reserve_stop(child);
  host.ledger.claim_host_invocation(ticket);
  host.ledger.mark_uncertain(ticket);
  assert.throws(()=>host.ledger.register({actorId:'other',incarnation:1}),/capacity/);
  host.ledger.reconcile_verified_stop(ticket);
  assert.equal(host.ledger.snapshot(child).phase,'stopped');
});
