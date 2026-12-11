import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {PooledWasmActors} from '../src/pooled-actor-host.mjs';

function compile({spin = false, stackOverflow = false, invalidImport = false} = {}) {
  const path = mkdtempSync(join(tmpdir(), 'ores-wasm-pool-'));
  const output = join(path, 'actor.wasm');
  const ir = [
    'target triple = "wasm32-unknown-unknown"',
    '@counter = internal global i64 0',
    ...(invalidImport ? ['declare i64 @forbidden()'] : []),
    ...(stackOverflow ? [
      // Keep the recursive call live at -O0; a real Wasm call stack trap,
      // not a fabricated JS Error or merely a memory arena quota failure.
      'define i64 @overflow_recurse(i64 %v) noinline {',
      'entry:',
      '%next = add i64 %v, 1',
      '%r = call i64 @overflow_recurse(i64 %next)',
      '%s = add i64 %r, 1',
      'ret i64 %s',
      '}'
    ] : []),
    'define void @oreslang_wasm_actor_init() { ret void }',
    'define i64 @oreslang_wasm_actor_on_message(i64 %value) {',
    'entry:',
    ...(spin ? ['br label %spin', 'spin:', 'br label %spin'] :
      stackOverflow ? [
        '%result = call i64 @overflow_recurse(i64 %value)',
        'ret i64 %result'
      ] :
      invalidImport ? ['%x = call i64 @forbidden()', 'ret i64 %x'] : [
      '%old = load i64, ptr @counter',
      '%next = add i64 %old, %value',
      'store i64 %next, ptr @counter',
      'ret i64 %next'
    ]),
    '}',
    'define void @oreslang_wasm_actor_teardown() { ret void }',
    ''
  ].join('\n');
  const args = ['--target=wasm32', '-x', 'ir', '-O0', '-nostdlib',
    '-Wl,--no-entry', '-Wl,--export-memory',
    '-Wl,--export=oreslang_wasm_actor_init',
    '-Wl,--export=oreslang_wasm_actor_on_message',
    '-Wl,--export=oreslang_wasm_actor_teardown',
    '-Wl,--initial-memory=131072', '-Wl,--max-memory=131072',
    ...(invalidImport ? ['-Wl,--allow-undefined'] : []), '-o', output, '-'];
  try {
    const r = spawnSync(process.env.CLANG || 'clang', args, {
      input: ir, encoding: 'utf8', timeout: 30000
    });
    if (r.error || r.status !== 0) throw Error(r.error?.message || r.stderr);
    return readFileSync(output);
  } finally {rmSync(path, {recursive: true, force: true});}
}
const pin = bytes => createHash('sha256').update(bytes).digest('hex');

test('40 private WASM actors share two OS Workers and preserve per-actor state', async () => {
  const wasm = compile();
  const pool = new PooledWasmActors({workers: 2, maxActors: 40});
  try {
    const actors = await Promise.all(Array.from({length: 40}, () =>
      pool.spawn(wasm, {expectedSha256: pin(wasm), trusted: true})));
    assert.equal(pool.workerCount, 2);
    assert.equal(pool.actorCount, 40);
    assert.deepEqual(await Promise.all(actors.map(a => a.send(1n))), Array(40).fill(1n));
    assert.deepEqual(await Promise.all(actors.map(a => a.send(7n))), Array(40).fill(8n));
    await Promise.all(actors.map(a => a.stop()));
    assert.equal(pool.actorCount, 0);
    await assert.rejects(actors[0].send(2n), /not accepting/);
  } finally {await pool.close();}
});

test('bounded admission, ordered sender turns, closed actor and no hidden host imports', async () => {
  const wasm = compile();
  const pool = new PooledWasmActors({workers: 1, mailboxCapacity: 2});
  try {
    await assert.rejects(pool.spawn(wasm, {expectedSha256: pin(wasm)}), /require trusted/);
    await assert.rejects(pool.spawn(wasm, {trusted: true, expectedSha256: '0'.repeat(64)}), /digest mismatch/);
    const actor = await pool.spawn(wasm, {expectedSha256: pin(wasm), trusted: true});
    const a = actor.send(4n), b = actor.send(3n);
    await assert.rejects(actor.send(2n), /mailbox full/);
    assert.deepEqual(await Promise.all([a, b]), [4n, 7n]);
    await assert.rejects(actor.send(1), /signed i64/);
    await actor.stop();
    await assert.rejects(actor.send(1n), /not accepting/);
    const bad = compile({invalidImport: true});
    await assert.rejects(pool.spawn(bad, {expectedSha256: pin(bad), trusted: true}),
      /host imports denied/);
  } finally {await pool.close();}
});

test('noncooperating turn times out and kills its entire shared carrier', async () => {
  const wasm = compile({spin: true});
  const pool = new PooledWasmActors({workers: 1, timeoutMs: 300});
  const a = await pool.spawn(wasm, {expectedSha256: pin(wasm), trusted: true});
  const trapped = a.send(1n);
  await assert.rejects(trapped, /deadline exceeded/);
  assert.equal(pool.actorCount, 0);
  await assert.rejects(a.send(2n), /not accepting/);
  await pool.close();
});


test('real Wasm call-stack overflow exposes shared-carrier blast radius (NOT actor-only)', async () => {
  const recursive = compile({stackOverflow: true}), good = compile();
  const pool = new PooledWasmActors({workers: 2, maxActors: 4, timeoutMs: 7000, isolation: 'shared'});
  try {
    // Deterministic round-robin assignment: fatal and colocated share
    // a carrier; healthy is assigned the other carrier.
    const fatal = await pool.spawn(recursive,
      {trusted: true, expectedSha256: pin(recursive)});
    const healthy = await pool.spawn(good,
      {trusted: true, expectedSha256: pin(good)});
    const colocated = await pool.spawn(good,
      {trusted: true, expectedSha256: pin(good)});
    assert.equal(await healthy.send(1n), 1n);
    const overflowing = fatal.send(42n);
    const acceptedColocated = colocated.send(1n);
    await assert.rejects(overflowing, /WASM actor trap:.*stack/i);
    await assert.rejects(acceptedColocated, /WASM actor trap:.*stack/i);
    assert.equal(pool.activeWorkerCount, 1,
      'a guest stack trap currently retires the entire affected carrier');
    assert.equal(pool.actorCount, 1,
      'colocated actor is collateral damage: NOT actor-only containment');
    await assert.rejects(fatal.send(1n), /not accepting/);
    await assert.rejects(colocated.send(1n), /not accepting/);
    assert.equal(await healthy.send(2n), 3n,
      'another carrier and its independent instance remain live');
    const replacement = await pool.spawn(good,
      {trusted: true, expectedSha256: pin(good)});
    assert.equal(await replacement.send(5n), 5n);
    await healthy.stop();
    await replacement.stop();
  } finally {
    await pool.close();
  }
});

test('dedicated isolation fences physical stack traps to one actor and denies unsafe sharing', async () => {
  const recursive = compile({stackOverflow: true});
  const good = compile();
  assert.throws(() => new PooledWasmActors({isolation: 'unsafe'}), /isolation mode/);
  const pool = new PooledWasmActors({
    workers: 2, maxActors: 12, timeoutMs: 7000, isolation: 'dedicated'
  });
  try {
    assert.equal(pool.isolation, 'dedicated');
    const fatal = await pool.spawn(recursive,
      {trusted: true, expectedSha256: pin(recursive)});
    const peer = await pool.spawn(good,
      {trusted: true, expectedSha256: pin(good)});
    assert.equal(await peer.send(2n), 2n);
    await assert.rejects(
      pool.spawn(good, {trusted: true, expectedSha256: pin(good)}),
      /no isolated actor carrier available/,
      'a third actor must be rejected before obtaining any carrier authority');
    await assert.rejects(fatal.send(1n), /WASM actor trap:.*stack/i);
    assert.equal(pool.activeWorkerCount, 1,
      'the physically faulted Worker is quarantined');
    assert.equal(pool.actorCount, 1,
      'the surviving actor cannot be a colocated victim');
    assert.equal(await peer.send(3n), 5n,
      'healthy actor retains private memory and keeps executing');
    // Dedicated mode cannot silently fall back to multiplexing when the
    // other physical Worker is gone.
    await assert.rejects(
      pool.spawn(good, {trusted: true, expectedSha256: pin(good)}),
      /no isolated actor carrier available/);
    await peer.stop();
    const replacement = await pool.spawn(good,
      {trusted: true, expectedSha256: pin(good)});
    assert.equal(await replacement.send(9n), 9n,
      'clean stop permits safe reuse of the surviving physical carrier');
    await replacement.stop();
  } finally {
    await pool.close();
  }
});

test('dedicated mode reserves the carrier during concurrent spawn and stop', async () => {
  const wasm = compile();
  const options = {trusted: true, expectedSha256: pin(wasm)};
  const pool = new PooledWasmActors({workers: 1, maxActors: 4, isolation: 'dedicated'});
  try {
    const starting = pool.spawn(wasm, options);
    await assert.rejects(pool.spawn(wasm, options), /no isolated actor carrier available/);
    const actor = await starting;
    assert.equal(await actor.send(42n), 42n);
    const stopping = actor.stop();
    await assert.rejects(pool.spawn(wasm, options), /no isolated actor carrier available/);
    await stopping;
    const replacement = await pool.spawn(wasm, options);
    assert.equal(await replacement.send(1n), 1n, 'replacement must start with fresh memory');
    await replacement.stop();
  } finally {await pool.close();}
});

test('dedicated mode enforces capacity across simultaneous reservations and clean reuse', async () => {
  const wasm = compile();
  const options = {trusted: true, expectedSha256: pin(wasm)};
  const pool = new PooledWasmActors({workers: 4, maxActors: 16, isolation: 'dedicated'});
  try {
    const first = await Promise.allSettled(Array.from({length: 12}, () => pool.spawn(wasm, options)));
    const actors = first.filter(r => r.status === 'fulfilled').map(r => r.value);
    const denied = first.filter(r => r.status === 'rejected');
    assert.equal(actors.length, 4);
    assert.equal(denied.length, 8);
    for (const d of denied) assert.match(String(d.reason), /no isolated actor carrier available/);
    assert.equal(pool.actorCount, 4);
    assert.deepEqual(await Promise.all(actors.map((a,i) => a.send(BigInt(i+1)))), [1n,2n,3n,4n]);
    const stops = actors.map(a => a.stop());
    const during = await Promise.allSettled(Array.from({length: 4}, () => pool.spawn(wasm, options)));
    for (const d of during) {
      assert.equal(d.status, 'rejected');
      assert.match(String(d.reason), /no isolated actor carrier available/);
    }
    await Promise.all(stops);
    assert.equal(pool.actorCount, 0);
    const replacements = await Promise.all(Array.from({length: 4}, () => pool.spawn(wasm, options)));
    assert.deepEqual(await Promise.all(replacements.map(a => a.send(42n))), [42n,42n,42n,42n]);
    await Promise.all(replacements.map(a => a.stop()));
    assert.equal(pool.actorCount, 0);
  } finally {await pool.close();}
});

test('stop drains already admitted DATA before teardown and seals new admission', async () => {
  const wasm = compile();
  const pool = new PooledWasmActors({workers: 1, mailboxCapacity: 2});
  try {
    const actor = await pool.spawn(wasm, {expectedSha256: pin(wasm), trusted: true});
    const first = actor.send(3n), second = actor.send(5n);
    const stop = actor.stop();
    await assert.rejects(actor.send(2n), /not accepting/);
    assert.deepEqual(await Promise.all([first, second]), [3n, 8n]);
    await stop;
    assert.equal(pool.actorCount, 0);
  } finally {await pool.close();}
});

test('explicit pool close does not acknowledge pending guest work before termination', async () => {
  const wasm = compile({spin: true});
  const pool = new PooledWasmActors({workers: 1, timeoutMs: 3000});
  const actor = await pool.spawn(wasm, {expectedSha256: pin(wasm), trusted: true});
  const pending = actor.send(2n);
  await pool.close();
  await assert.rejects(pending, /actor pool closed/);
  assert.equal(pool.actorCount, 0);
  await assert.rejects(actor.send(4n), /not accepting/);
});

test('synchronous carrier termination fault retains actor identity and fails close', async () => {
  const {Worker} = await import('node:worker_threads');
  const wasm = compile();
  const pool = new PooledWasmActors({workers: 1});
  const actor = await pool.spawn(wasm, {trusted: true, expectedSha256: pin(wasm)});
  assert.equal(await actor.send(1n), 1n);
  const original = Worker.prototype.terminate;
  let held;
  try {
    Worker.prototype.terminate = function () {
      held = this;
      throw Error('injected synchronous termination fault');
    };
    await assert.rejects(pool.close(), /carrier termination unconfirmed/);
    assert.equal(pool.actorCount, 1, 'unconfirmed actor lease must not be released');
    await assert.rejects(actor.send(1n), /not accepting/);
  } finally {
    Worker.prototype.terminate = original;
    if (held) await original.call(held);
  }
});

test('void carrier termination receipt does not release an actor lease', async () => {
  const {Worker} = await import('node:worker_threads');
  const wasm = compile();
  const pool = new PooledWasmActors({workers: 1});
  await pool.spawn(wasm, {trusted: true, expectedSha256: pin(wasm)});
  const original = Worker.prototype.terminate;
  let held;
  try {
    Worker.prototype.terminate = function () {held = this; return undefined;};
    await assert.rejects(pool.close(), /carrier termination unconfirmed/);
    assert.equal(pool.actorCount, 1);
  } finally {
    Worker.prototype.terminate = original;
    if (held) await original.call(held);
  }
});

test('invalid actor admission preserves existing healthy actors on shared carriers', async () => {
  const good = compile(), malformed = compile({invalidImport: true});
  const pool = new PooledWasmActors({workers: 1, maxActors: 3});
  try {
    const healthy = await pool.spawn(good, {trusted: true, expectedSha256: pin(good)});
    assert.equal(await healthy.send(3n), 3n);
    await assert.rejects(pool.spawn(malformed, {trusted: true,
      expectedSha256: pin(malformed)}), /host imports denied/);
    assert.equal(pool.actorCount, 1);
    assert.equal(await healthy.send(4n), 7n);
    const next = await pool.spawn(good, {trusted: true, expectedSha256: pin(good)});
    assert.equal(await next.send(1n), 1n);
    await healthy.stop();
    await next.stop();
  } finally {await pool.close();}
});

test('one noncooperating carrier fails without terminating healthy actors on a second carrier', async () => {
  const stalled = compile({spin: true}), good = compile();
  const pool = new PooledWasmActors({workers: 2, timeoutMs: 250});
  try {
    const stuck = await pool.spawn(stalled, {trusted: true, expectedSha256: pin(stalled)});
    const healthy = await pool.spawn(good, {trusted: true, expectedSha256: pin(good)});
    const colocated = await pool.spawn(good, {trusted: true, expectedSha256: pin(good)});
    assert.equal(pool.activeWorkerCount, 2);
    const stuckWork = stuck.send(1n);
    const queuedColocated = colocated.send(1n);
    assert.equal(await healthy.send(2n), 2n);
    await assert.rejects(stuckWork, /deadline exceeded/);
    await assert.rejects(queuedColocated, /deadline exceeded/);
    assert.equal(pool.activeWorkerCount, 1);
    assert.equal(pool.actorCount, 1);
    assert.equal(await healthy.send(3n), 5n);
    const successor = await pool.spawn(good, {trusted: true, expectedSha256: pin(good)});
    assert.equal(await successor.send(9n), 9n);
    await healthy.stop();
    await successor.stop();
  } finally {await pool.close();}
});

test('failed carrier cannot settle admitted work before delayed physical termination receipt', async () => {
  const {Worker} = await import('node:worker_threads');
  const stalled = compile({spin: true}), good = compile();
  const pool = new PooledWasmActors({workers: 2, timeoutMs: 250});
  const stuck = await pool.spawn(stalled, {trusted: true, expectedSha256: pin(stalled)});
  const healthy = await pool.spawn(good, {trusted: true, expectedSha256: pin(good)});
  const original = Worker.prototype.terminate;
  let release, signal;
  const physicallyTerminated = new Promise(resolve => {signal = resolve;});
  try {
    Worker.prototype.terminate = function () {
      return original.call(this).then(code => new Promise(resolve => {
        release = () => resolve(code);
        signal();
      }));
    };
    let settled = false;
    const pending = stuck.send(1n);
    pending.catch(() => {settled = true;});
    await physicallyTerminated;
    assert.equal(settled, false, 'receipt withheld: admitted work must remain unsettled');
    assert.equal(pool.actorCount, 2, 'failed actor lease must remain pinned');
    assert.equal(await healthy.send(3n), 3n, 'healthy carrier remains available');
    assert.equal(settled, false);
    release();
    await assert.rejects(pending, /deadline exceeded/);
    assert.equal(pool.actorCount, 1);
    await healthy.stop();
  } finally {
    Worker.prototype.terminate = original;
    if (release) release();
    await pool.close();
  }
});


test('single-threaded policy executes private actors on distinct workers without merging memories', async () => {
  const wasm = compile();
  const pool = new PooledWasmActors({workers: 2, threadPolicy: 'single-threaded'});
  try {
    assert.equal(pool.threadPolicy, 'single-threaded');
    assert.equal(pool.workerCount, 2,
      'disjoint private guest memories do not require one OS thread per process');
    const a = await pool.spawn(wasm, {trusted:true, expectedSha256:pin(wasm)});
    const b = await pool.spawn(wasm, {trusted:true, expectedSha256:pin(wasm)});
    assert.deepEqual(await Promise.all([a.send(3n),b.send(7n)]),[3n,7n]);
    assert.deepEqual(await Promise.all([a.send(4n),b.send(2n)]),[7n,9n]);
    await Promise.all([a.stop(),b.stop()]);
  } finally {
    await pool.close();
  }
  assert.throws(() => new PooledWasmActors({threadPolicy:'unbounded'}),
    /unsupported WASM actor pool threading policy/);
  assert.throws(() => new PooledWasmActors({threadPolicy:2}),
    /unsupported WASM actor pool threading policy/);
});

test('unsupported elastic options are denied before allocating pooled Workers', async () => {
  for (const key of [
    'maxParallelism','max_parallelism','poolSize','pool_size','pool',
    'affinity','threadAffinity','schedule','actorSchedule','actor_schedule',
    'pinnedWorker','dedicatedWorker'
  ]) {
    assert.throws(
      () => new PooledWasmActors({workers:1,[key]:1}),
      /WASM elastic actor scheduling unsupported/,
      'constructor key ' + key
    );
  }
  const pool = new PooledWasmActors({workers:1});
  try {
    await assert.rejects(pool.spawn(new Uint8Array(0), {
      expectedSha256:'0'.repeat(64),trusted:true,max_parallelism:2
    }), /WASM elastic actor scheduling unsupported/);
    assert.equal(pool.actorCount,0,'no forged source actor admitted');
  } finally {
    await pool.close();
  }
});

test('scheduler mode aliases choose distinct actual pooled Worker dispatch order', async () => {
  const wasm = compile();
  for (const [requested, expectedMode, expectedOrder] of [
    ['0','round-robin',['a1','a2','b1','a3','b2']],
    ['2','round-robin',['a1','a2','b1','a3','b2']],
    ['1','fifo',['a1','a2','a3','b1','b2']],
    ['fifo','fifo',['a1','a2','a3','b1','b2']],
  ]) {
    const pool = new PooledWasmActors({workers:1,schedulerMode:requested});
    try {
      assert.equal(pool.schedulerMode,expectedMode);
      const options = {trusted:true,expectedSha256:pin(wasm)};
      const a = await pool.spawn(wasm,options);
      const b = await pool.spawn(wasm,options);
      const observed = [];
      const record = (actor,label) => actor.send(1n).then(value => {observed.push(label);return value;});
      // All five admissions happen synchronously before any Worker receipt.
      assert.deepEqual(await Promise.all([
        record(a,'a1'),record(a,'a2'),record(a,'a3'),record(b,'b1'),record(b,'b2')
      ]),[1n,2n,3n,1n,2n]);
      assert.deepEqual(observed,expectedOrder);
      await Promise.all([a.stop(),b.stop()]);
    } finally {await pool.close();}
  }
});
test('unsupported scheduler and clock policy rejects before actor admission', async () => {
  for (const mode of ['3','work-stealing','11','deterministic','edf','unknown',3,null,undefined]) {
    assert.throws(()=>new PooledWasmActors({workers:1,schedulerMode:mode}),/WASM scheduler mode unsupported/);
  }
  for (const key of ['scheduler-mode','scheduler_mode','clockMode','clock-mode','timeScale',
    'schedulerQuantum','schedulerSeed','schedulerBacklog','deadlineMiss','schedulerThreads']) {
    assert.throws(()=>new PooledWasmActors({workers:1,[key]:'auto'}),/WASM scheduler option unsupported/);
  }
  const pool = new PooledWasmActors({workers:1});
  try {
    assert.equal(pool.schedulerMode,'round-robin');
    await assert.rejects(pool.spawn(new Uint8Array(0),{schedulerMode:'fifo'}),/pool-scoped/);
    await assert.rejects(pool.spawn(new Uint8Array(0),{clockMode:'virtual'}),/scheduler option unsupported/);
    assert.equal(pool.actorCount,0);
  } finally {await pool.close();}
});


test('scheduler mode preserves three-actor mailbox order across repeated batches', async () => {
  const wasm = compile();
  for (const [requested,order] of [
    ['round-robin',['a1','a2','b1','c1','a3','b2','c2','a4']],
    ['fifo',['a1','a2','a3','a4','b1','b2','c1','c2']],
  ]) {
    const pool = new PooledWasmActors({workers:1,schedulerMode:requested,mailboxCapacity:8});
    try {
      const opts = {trusted:true,expectedSha256:pin(wasm)};
      const a = await pool.spawn(wasm,opts);
      const b = await pool.spawn(wasm,opts);
      const c = await pool.spawn(wasm,opts);
      for(let batch=0;batch<4;batch++) {
        const observed=[];
        const send=(actor,label)=>actor.send(1n).then(value=>{observed.push(label);return value;});
        const values=await Promise.all([
          send(a,'a1'),send(a,'a2'),send(a,'a3'),send(a,'a4'),
          send(b,'b1'),send(b,'b2'),send(c,'c1'),send(c,'c2')
        ]);
        const a0=BigInt(batch*4), bc0=BigInt(batch*2);
        assert.deepEqual(values,[a0+1n,a0+2n,a0+3n,a0+4n,bc0+1n,bc0+2n,bc0+1n,bc0+2n]);
        assert.deepEqual(observed,order,requested+' batch '+batch);
      }
      await Promise.all([a.stop(),b.stop(),c.stop()]);
      assert.equal(pool.actorCount,0);
    } finally { await pool.close(); }
  }
  console.log('POOLED_SCHEDULER_POLICY_PASS batches=8 dispatches=64');
});


test('scheduler mode bounded burst admission and terminal drain matrix on real Workers', async () => {
  const wasm=compile();
  const opts={trusted:true,expectedSha256:pin(wasm)};
  let profiles=0,batches=0,accepted=0,full=0,closed=0;
  for(const workers of [1,2]) for(const schedulerMode of ['fifo','round-robin'])
  for(const capacity of [1,2,3,4,8]){
    const pool=new PooledWasmActors({workers,schedulerMode,mailboxCapacity:capacity,timeoutMs:7000});
    try {
      const actors=[];
      for(let i=0;i<3;i++)actors.push(await pool.spawn(wasm,opts));
      const sums=[0n,0n,0n];
      for(let batch=0;batch<12;batch++){
        const observed=[],expected=[],work=[],denied=[];
        const perActor=[[],[],[]];
        // All admissions occur in one JS turn before Worker receipts.
        // Rotate admission order and vary signed payloads with a deterministic pattern.
        for(let round=0;round<capacity+2;round++)for(let k=0;k<3;k++){
          const i=(k+batch+round)%3;
          const value=BigInt((round+1)*(i+1))*(batch%2===0?1n:-1n);
          const label=i+':'+round;
          const receipt=actors[i].send(value);
          if(round<capacity){
            sums[i]+=value;
            const want=sums[i];
            expected.push(label);perActor[i].push(label);
            work.push(receipt.then(actual=>{assert.equal(actual,want);observed.push(label);}));
            accepted++;
          }else{
            denied.push(assert.rejects(receipt,/mailbox full/));
            full++;
          }
        }
        const stopping=batch===11?actors.map(a=>a.stop()):[];
        if(stopping.length)for(const a of actors){
          denied.push(assert.rejects(a.send(1n),/not accepting/));closed++;
        }
        await Promise.all([...work,...denied,...stopping]);
        assert.equal(observed.length,expected.length);
        assert.deepEqual([...observed].sort(),[...expected].sort());
        for(let i=0;i<3;i++)assert.deepEqual(observed.filter(x=>x.startsWith(i+':')),perActor[i]);
        // Only a single carrier with FIFO policy promises global admission order.
        if(workers===1 && schedulerMode==='fifo')assert.deepEqual(observed,expected);
        batches++;
      }
      assert.equal(pool.actorCount,0);
      const fresh=await pool.spawn(wasm,opts);
      assert.equal(await fresh.send(1n),1n);
      await fresh.stop();
      assert.equal(pool.actorCount,0);
      profiles++;
    } finally {await pool.close();}
  }
  assert.deepEqual({profiles,batches,accepted,full,closed},
    {profiles:20,batches:240,accepted:2592,full:1440,closed:60});
  console.log('WASM_WORKER_FIFO_DRAIN_PASS',JSON.stringify({profiles,batches,accepted,full,closed}));
});

test('bounded worker mailbox burst FIFO and stop drain matrix', {timeout:120000}, async () => {
  const wasm=compile(), digest=pin(wasm);
  let histories=0,accepted=0,full=0,closed=0;
  for(const workers of [1,2])for(const schedulerMode of ['fifo','round-robin'])
  for(const mailboxCapacity of [1,2,3]){
    const pool=new PooledWasmActors({workers,schedulerMode,mailboxCapacity,maxActors:4,timeoutMs:10000});
    try{
      for(let repetition=0;repetition<4;repetition++){
        const actors=await Promise.all(Array.from({length:4},()=>pool.spawn(wasm,{trusted:true,expectedSha256:digest})));
        const sums=Array(4).fill(0n);
        for(let burst=0;burst<4;burst++){
          const batches=actors.map((actor,index)=>{
            const pending=[],expected=[];
            // All calls are made before yielding the host event loop; the
            // bound includes the dispatched operation awaiting its receipt.
            for(let j=0;j<mailboxCapacity+2;j++){
              const v=BigInt((index+1)*100+burst*10+j+1);
              const promise=actor.send(v);
              if(j<mailboxCapacity){sums[index]+=v;expected.push(sums[index]);accepted++;}
              else {full++;pending.push(assert.rejects(promise,/mailbox full/));continue;}
              pending.push(promise);
            }
            const expectedResults=expected.concat([undefined,undefined]);
            if(burst===3){
              const stop=actor.stop();
              assert.equal(actor.stop(),stop);
              closed++;
              pending.push(assert.rejects(actor.send(1n),/not accepting/),stop);
              expectedResults.push(undefined,null);
            }
            histories++;
            return {pending,expectedResults};
          });
          await Promise.all(batches.map(async ({pending,expectedResults})=>{
            assert.deepEqual(await Promise.all(pending),expectedResults);
          }));
        }
        assert.equal(pool.actorCount,0);
        assert.equal(pool.activeWorkerCount,workers);
      }
    }finally{await pool.close();}
  }
  assert.equal(histories,768);assert.equal(accepted,1536);
  assert.equal(full,1536);assert.equal(closed,192);
  console.log('WASM_POOLED_FIFO_STOP_PASS',JSON.stringify({histories,accepted,full,closed}));
});
