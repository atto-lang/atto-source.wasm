import test from "node:test";
import assert from "node:assert/strict";
import {ActorArena} from "../src/actor-arena.mjs";

const arena = (actorId, incarnation = 1) =>
  new ActorArena({actorId, incarnation, kind: "shared"});

test("independent actors own physically distinct managed frame byte domains", () => {
  const a = arena(801), b = arena(802);
  const ta = a.beginTurn(), tb = b.beginTurn();
  const ea = a.startStack(ta), eb = b.startStack(tb);
  const fa = a.pushStackFrame(ta, ea, 4), fb = b.pushStackFrame(tb, eb, 4);
  a.writeStackFrame(ta, ea, fa, Uint8Array.of(1, 2, 3, 4));
  b.writeStackFrame(tb, eb, fb, Uint8Array.of(9, 8, 7, 6));
  assert.deepEqual([...a.readStackFrame(ta, ea, fa)], [1, 2, 3, 4]);
  assert.deepEqual([...b.readStackFrame(tb, eb, fb)], [9, 8, 7, 6]);
  assert.throws(() => a.readStackFrame(ta, eb, fb), /authority required/);
  assert.throws(() => b.readStackFrame(tb, eb, fa), /foreign, stale/);
  assert.throws(() => a.writeStackFrame(tb, ea, fa, Uint8Array.of(0, 0, 0, 0)), /turn authority/);
  a.popStackFrame(ta, ea, fa);
  b.popStackFrame(tb, eb, fb);
  a.finishStack(ta, ea); b.finishStack(tb, eb);
  a.endTurn(ta); b.endTurn(tb);
  a.retire(); b.retire();
});

test("frames enforce LIFO, zeroize reuse and never expose a mutable alias", () => {
  const a = arena(803), t = a.beginTurn(), e = a.startStack(t);
  const outer = a.pushStackFrame(t, e, 3);
  a.writeStackFrame(t, e, outer, Uint8Array.of(1, 2, 3));
  const inner = a.pushStackFrame(t, e, 3);
  a.writeStackFrame(t, e, inner, Uint8Array.of(4, 5, 6));
  assert.throws(() => a.popStackFrame(t, e, outer), /non-top/);
  assert.throws(() => a.readStackFrame(t, e, outer), /non-top/);
  const copy = a.readStackFrame(t, e, inner);
  copy.fill(77);
  assert.deepEqual([...a.readStackFrame(t, e, inner)], [4, 5, 6]);
  a.popStackFrame(t, e, inner);
  assert.throws(() => a.readStackFrame(t, e, inner), /stale/);
  const reused = a.pushStackFrame(t, e, 3);
  assert.deepEqual([...a.readStackFrame(t, e, reused)], [0, 0, 0]);
  a.popStackFrame(t, e, reused);
  assert.deepEqual([...a.readStackFrame(t, e, outer)], [1, 2, 3]);
  a.popStackFrame(t, e, outer);
  assert.equal(a.stackBytesInUse, 0);
  a.finishStack(t, e);
  a.endTurn(t); a.retire();
});

test("suspension retains frame bytes across turns with one-use resume authority", () => {
  const a = arena(804);
  const t1 = a.beginTurn(), e = a.startStack(t1);
  const f = a.pushStackFrame(t1, e, 4);
  a.writeStackFrame(t1, e, f, Uint8Array.of(44, 33, 22, 11));
  assert.throws(() => a.endTurn(t1), /must suspend or finish/);
  const receipt = a.suspendStack(t1, e);
  assert.throws(() => a.readStackFrame(t1, e, f), /authority required/);
  a.endTurn(t1);
  const t2 = a.beginTurn();
  assert.throws(() => a.resumeStack(t2, structuredClone(receipt)), /stale or consumed/);
  assert.equal(a.resumeStack(t2, receipt), e);
  assert.deepEqual([...a.readStackFrame(t2, e, f)], [44, 33, 22, 11]);
  assert.throws(() => a.resumeStack(t2, receipt), /already active/);
  a.popStackFrame(t2, e, f);
  a.finishStack(t2, e);
  assert.throws(() => a.resumeStack(t2, receipt), /stale or consumed/);
  a.endTurn(t2); a.retire();
});

test("suspended tasks retain separate stacks and have bounded actor aggregate admission", () => {
  const a = arena(805), t = a.beginTurn();
  const tasks = [];
  for (let i = 0; i < 8; i++) {
    const e = a.startStack(t);
    const f = a.pushStackFrame(t, e, 1);
    a.writeStackFrame(t, e, f, Uint8Array.of(i + 1));
    const ticket = a.suspendStack(t, e);
    tasks.push({e, f, ticket});
  }
  assert.equal(a.stackExecutionCount, 8);
  assert.equal(a.stackBytesInUse, 8);
  assert.throws(() => a.startStack(t), /execution quota exhausted/);
  a.endTurn(t);
  const next = a.beginTurn();
  for (let i = tasks.length - 1; i >= 0; --i) {
    const {e, f, ticket} = tasks[i];
    assert.equal(a.resumeStack(next, ticket), e);
    assert.equal(a.readStackFrame(next, e, f)[0], i + 1);
    a.popStackFrame(next, e, f);
    a.finishStack(next, e);
  }
  assert.equal(a.stackExecutionCount, 0);
  a.endTurn(next); a.retire();
});

test("bounded frame depth and bytes reject before corrupting live neighbors", () => {
  const a = arena(806), t = a.beginTurn(), e = a.startStack(t);
  const full = a.pushStackFrame(t, e, 65536);
  a.writeStackFrame(t, e, full, new Uint8Array(65536).fill(13));
  assert.throws(() => a.pushStackFrame(t, e, 1), /byte quota/);
  assert.equal(a.readStackFrame(t, e, full)[65535], 13);
  assert.throws(() => a.pushStackFrame(t, e, 65537), /invalid/);
  a.popStackFrame(t, e, full);
  const frames = Array.from({length: 64}, () => a.pushStackFrame(t, e, 1));
  assert.throws(() => a.pushStackFrame(t, e, 1), /frame quota/);
  assert.equal(a.stackBytesInUse, 64);
  for (const frame of frames.reverse()) a.popStackFrame(t, e, frame);
  a.finishStack(t, e); a.endTurn(t); a.retire();
});

test("cancellation revokes suspended tickets and leases, allowing actor reuse", () => {
  const a = arena(807), t = a.beginTurn(), e = a.startStack(t);
  const f = a.pushStackFrame(t, e, 4);
  a.writeStackFrame(t, e, f, Uint8Array.of(1, 2, 3, 4));
  const ticket = a.suspendStack(t, e);
  a.cancelStack(t, e);
  assert.equal(a.stackExecutionCount, 0);
  assert.throws(() => a.resumeStack(t, ticket), /stale or consumed/);
  assert.throws(() => a.cancelStack(t, e), /foreign or stale/);
  const next = a.startStack(t);
  const reused = a.pushStackFrame(t, next, 4);
  assert.deepEqual([...a.readStackFrame(t, next, reused)], [0, 0, 0, 0]);
  assert.throws(() => a.readStackFrame(t, next, f), /stale/);
  a.cancelStack(t, next);
  a.endTurn(t); a.retire();
});

test("STOP rejects active turns and drains stack bytes only after external lifetime pin", () => {
  const a = arena(808), t = a.beginTurn(), e = a.startStack(t);
  const f = a.pushStackFrame(t, e, 2);
  a.writeStackFrame(t, e, f, Uint8Array.of(5, 9));
  const pin = a.pinLifetime(t);
  const ticket = a.suspendStack(t, e);
  assert.throws(() => a.retire(), /active actor turn/);
  a.endTurn(t);
  a.retire();
  assert.equal(a.retired, true);
  assert.equal(a.pendingLifetimePins, 1);
  assert.equal(a.stackExecutionCount, 1, "physical bytes remain pinned");
  assert.throws(() => a.beginTurn(), /retired/);
  a.releaseLifetimePin(pin);
  assert.equal(a.stackExecutionCount, 0);
  assert.equal(a.stackBytesInUse, 0);
  a.releaseLifetimePin(pin);
  const restarted = arena(808, 2), fresh = restarted.beginTurn();
  assert.throws(() => restarted.resumeStack(fresh, ticket), /stale or consumed/);
  assert.throws(() => restarted.cancelStack(fresh, e), /foreign or stale/);
  restarted.endTurn(fresh); restarted.retire();
});

test("byte writes deny shared/forged/detached views without mutating frame bytes", () => {
  const a = arena(809), t = a.beginTurn(), e = a.startStack(t);
  const f = a.pushStackFrame(t, e, 4);
  a.writeStackFrame(t, e, f, Uint8Array.of(1, 2, 3, 4));
  const forged = Object.create(Uint8Array.prototype);
  Object.defineProperty(forged, "byteLength", {value: 4});
  assert.throws(() => a.writeStackFrame(t, e, f, forged), /exact-size/);
  assert.throws(() => a.writeStackFrame(t, e, f, new Uint8Array(3)), /exact-size/);
  if (typeof SharedArrayBuffer === "function") {
    const shared = new Uint8Array(new SharedArrayBuffer(4));
    Object.defineProperty(shared, "buffer", {value: new ArrayBuffer(4)});
    assert.throws(() => a.writeStackFrame(t, e, f, shared), /shared backing/);
  }
  const backing = new ArrayBuffer(4);
  const detached = new Uint8Array(backing);
  structuredClone(backing, {transfer: [backing]});
  assert.throws(() => a.writeStackFrame(t, e, f, detached), /exact-size/);
  assert.deepEqual([...a.readStackFrame(t, e, f)], [1, 2, 3, 4]);
  a.popStackFrame(t, e, f);
  a.finishStack(t, e);
  a.endTurn(t); a.retire();
});

test("stack-budget failure in one actor does not damage sibling actor execution", () => {
  const bad = arena(810), good = arena(811);
  const bt = bad.beginTurn(), gt = good.beginTurn();
  const be = bad.startStack(bt), ge = good.startStack(gt);
  const bf = bad.pushStackFrame(bt, be, 65536);
  assert.throws(() => bad.pushStackFrame(bt, be, 1), /byte quota/);
  const gf = good.pushStackFrame(gt, ge, 4);
  good.writeStackFrame(gt, ge, gf, Uint8Array.of(42, 0, 0, 0));
  assert.equal(good.readStackFrame(gt, ge, gf)[0], 42);
  bad.cancelStack(bt, be);
  good.popStackFrame(gt, ge, gf);
  good.finishStack(gt, ge);
  bad.endTurn(bt); good.endTurn(gt);
  bad.retire(); good.retire();
});

test("cancel one suspended invocation without disturbing a sibling", () => {
  const a = arena(812), t = a.beginTurn();
  const first = a.startStack(t), f = a.pushStackFrame(t, first, 2);
  a.writeStackFrame(t, first, f, Uint8Array.of(11, 12));
  const canceled = a.suspendStack(t, first);
  const second = a.startStack(t), g = a.pushStackFrame(t, second, 2);
  a.writeStackFrame(t, second, g, Uint8Array.of(42, 7));
  const survivor = a.suspendStack(t, second);
  a.endTurn(t);
  const next = a.beginTurn();
  a.cancelStack(next, first);
  assert.equal(a.stackExecutionCount, 1);
  assert.equal(a.stackBytesInUse, 2);
  assert.throws(() => a.resumeStack(next, canceled), /stale or consumed/);
  assert.equal(a.resumeStack(next, survivor), second);
  assert.deepEqual([...a.readStackFrame(next, second, g)], [42, 7]);
  a.popStackFrame(next, second, g);
  a.finishStack(next, second);
  assert.equal(a.stackExecutionCount, 0);
  assert.equal(a.stackBytesInUse, 0);
  a.endTurn(next); a.retire();
});

test("cancel suspended sibling during another active invocation", () => {
  const a = arena(813), turn = a.beginTurn();
  const old = a.startStack(turn), f = a.pushStackFrame(turn, old, 2);
  a.writeStackFrame(turn, old, f, Uint8Array.of(1, 2));
  const ticket = a.suspendStack(turn, old);
  const active = a.startStack(turn), g = a.pushStackFrame(turn, active, 2);
  a.writeStackFrame(turn, active, g, Uint8Array.of(42, 9));
  a.cancelStack(turn, old);
  assert.equal(a.stackExecutionCount, 1);
  assert.equal(a.stackBytesInUse, 2);
  assert.deepEqual([...a.readStackFrame(turn, active, g)], [42, 9]);
  a.popStackFrame(turn, active, g);
  a.finishStack(turn, active);
  assert.throws(() => a.resumeStack(turn, ticket), /stale or consumed/);
  assert.equal(a.stackExecutionCount, 0);
  assert.equal(a.stackBytesInUse, 0);
  a.endTurn(turn); a.retire();
});


test("stack lifecycle preserves current-main allocation-free arena readInto", () => {
  const a = arena(91), t = a.beginTurn();
  const handle = a.allocPersistent(t, 4);
  const source = new Uint8Array([42, 7, 9, 11]);
  a.write(t, handle, source);
  const stack = a.startStack(t), frame = a.pushStackFrame(t, stack, 4);
  a.writeStackFrame(t, stack, frame, new Uint8Array([1, 2, 3, 4]));
  const result = new Uint8Array(4);
  a.readInto(t, handle, result);
  assert.deepEqual(result, source);
  a.popStackFrame(t, stack, frame);
  a.finishStack(t, stack);
  a.dropPersistent(t, handle);
  a.endTurn(t);
  a.retire();
});


test("same-turn resume is denied without consuming the suspension ticket", () => {
  const a = arena(814), t = a.beginTurn();
  const e = a.startStack(t), f = a.pushStackFrame(t, e, 2);
  a.writeStackFrame(t, e, f, Uint8Array.of(42, 9));
  const ticket = a.suspendStack(t, e);
  assert.throws(() => a.resumeStack(t, ticket), /new physical turn/);
  assert.equal(a.stackExecutionCount, 1);
  a.endTurn(t);
  const next = a.beginTurn();
  assert.equal(a.resumeStack(next, ticket), e);
  assert.deepEqual([...a.readStackFrame(next, e, f)], [42, 9]);
  a.popStackFrame(next, e, f);
  a.finishStack(next, e);
  assert.throws(() => a.resumeStack(next, ticket), /stale or consumed/);
  a.endTurn(next);
  a.retire();
});


test("caller-owned frame reads preserve bytes and physical turn authority", () => {
  const a = arena(815), t = a.beginTurn();
  const e = a.startStack(t), f = a.pushStackFrame(t, e, 2);
  a.writeStackFrame(t, e, f, Uint8Array.of(42, 9));
  const target = new Uint8Array(2);
  a.readStackFrameInto(t, e, f, target);
  assert.deepEqual([...target], [42, 9]);
  target[0] = 0;
  a.readStackFrameInto(t, e, f, target);
  assert.deepEqual([...target], [42, 9]);
  assert.throws(() => a.readStackFrameInto(t, e, f, new Uint8Array(1)), /exact-size/);
  const receipt = a.suspendStack(t, e);
  assert.throws(() => a.readStackFrameInto(t, e, f, target), /active actor stack/);
  a.endTurn(t);
  const next = a.beginTurn();
  a.resumeStack(next, receipt);
  a.readStackFrameInto(next, e, f, target);
  assert.deepEqual([...target], [42, 9]);
  a.popStackFrame(next, e, f);
  a.finishStack(next, e);
  a.endTurn(next);
  a.retire();
});

// Forward-port the remaining targeted denial-order cases from #189.
const fenceLive=(a,t,value=42)=>{
  const e=a.startStack(t),f=a.pushStackFrame(t,e,4);
  a.writeStackFrame(t,e,f,Uint8Array.of(value,2,3,4));
  return {e,f};
};
const fenceDone=(a,t,{e,f})=>{
  a.popStackFrame(t,e,f);
  a.finishStack(t,e);
};

test("a suspended execution cannot resume in its issuing physical actor turn",()=>{
  const a=arena(2101),t1=a.beginTurn(),task=fenceLive(a,t1);
  const ticket=a.suspendStack(t1,task.e);
  for(let attempt=0;attempt<3;attempt++){
    assert.throws(()=>a.resumeStack(t1,ticket),/requires a new physical turn/);
    assert.throws(()=>a.readStackFrame(t1,task.e,task.f),/active actor stack execution authority/);
    assert.equal(a.stackExecutionCount,1);
    assert.equal(a.stackBytesInUse,4);
  }
  a.endTurn(t1);
  const t2=a.beginTurn();
  assert.equal(a.resumeStack(t2,ticket),task.e);
  assert.deepEqual([...a.readStackFrame(t2,task.e,task.f)],[42,2,3,4]);
  fenceDone(a,t2,task);
  a.endTurn(t2);a.retire();
});

test("independent suspended executions cannot leapfrog a physical turn",()=>{
  const a=arena(2102),t1=a.beginTurn();
  const first=fenceLive(a,t1,17),receipt1=a.suspendStack(t1,first.e);
  const second=fenceLive(a,t1,23),receipt2=a.suspendStack(t1,second.e);
  assert.equal(a.stackExecutionCount,2);
  for(const receipt of [receipt1,receipt2]){
    assert.throws(()=>a.resumeStack(t1,receipt),/new physical turn/);
  }
  a.endTurn(t1);
  const t2=a.beginTurn();
  assert.equal(a.resumeStack(t2,receipt2),second.e);
  assert.equal(a.readStackFrame(t2,second.e,second.f)[0],23);
  assert.throws(()=>a.resumeStack(t2,receipt1),/already active/);
  fenceDone(a,t2,second);
  assert.equal(a.resumeStack(t2,receipt1),first.e);
  assert.equal(a.readStackFrame(t2,first.e,first.f)[0],17);
  fenceDone(a,t2,first);
  assert.equal(a.stackExecutionCount,0);
  a.endTurn(t2);a.retire();
});

test("cancellation after denied early resume revokes ticket and stack bytes",()=>{
  const a=arena(2104),t=a.beginTurn(),task=fenceLive(a,t,88);
  const ticket=a.suspendStack(t,task.e);
  assert.throws(()=>a.resumeStack(t,ticket),/new physical turn/);
  a.cancelStack(t,task.e);
  assert.equal(a.stackBytesInUse,0);
  assert.equal(a.stackExecutionCount,0);
  assert.throws(()=>a.resumeStack(t,ticket),/stale or consumed/);
  const replacement=fenceLive(a,t,7);
  assert.deepEqual([...a.readStackFrame(t,replacement.e,replacement.f)],[7,2,3,4]);
  assert.throws(()=>a.readStackFrame(t,replacement.e,task.f),/foreign, stale or non-top/);
  fenceDone(a,t,replacement);
  a.endTurn(t);a.retire();
});


// Exhaustive finite-state refinement check: two named logical executions,
// one frame each, and one physical turn. S = suspended in issuing turn,
// P = suspended after that turn has ended. The abstract model deliberately
// has no implementation token identities or byte buffers.
test("bounded two-execution transition refinement", () => {
  const actions = [["begin"], ["end"], ...["start", "suspend", "resume", "cancel", "finish"]
    .flatMap(op => [[op, 0], [op, 1]])];
  const initial = [0, "0", "0"];
  const key = s => s.join(",");
  function transition(state, [op, i]) {
    const [turn, ...slots] = state;
    const active = slots.indexOf("A"), slot = slots[i];
    if (op === "begin") return turn ? null : [1, ...slots];
    if (op === "end")
      return !turn || active !== -1 ? null : [0, ...slots.map(v => v === "S" ? "P" : v)];
    if (!turn) return null;
    if (op === "start" && slot === "0" && active === -1) slots[i] = "A";
    else if (op === "suspend" && slot === "A") slots[i] = "S";
    else if (op === "resume" && slot === "P" && active === -1) slots[i] = "A";
    else if (op === "cancel" && slot !== "0") slots[i] = "0";
    else if (op === "finish" && slot === "A") slots[i] = "0";
    else return null;
    return [turn, ...slots];
  }
  function checkState(a, turn, tasks, state) {
    const [open, ...slots] = state;
    assert.equal(turn !== null, Boolean(open));
    assert.ok(slots.filter(v => v === "A").length <= 1);
    if (!open) assert.ok(slots.every(v => v === "0" || v === "P"));
    const live = slots.filter(v => v !== "0").length;
    assert.equal(a.stackExecutionCount, live);
    assert.equal(a.stackBytesInUse, live * 4);
    for (let i = 0; i < 2; i++) {
      assert.equal(tasks[i] !== null, slots[i] !== "0");
      if (slots[i] === "A") {
        assert.deepEqual([...a.readStackFrame(turn, tasks[i].e, tasks[i].f)],
          [17 + i, 2, 3, 4]);
      } else if (open && tasks[i]) {
        assert.throws(() => a.readStackFrame(turn, tasks[i].e, tasks[i].f),
          /active actor stack execution authority/);
      }
    }
  }
  function replay(path, edge, expected) {
    const a = arena(2201);
    let turn = null, state = initial;
    const tasks = [null, null];
    function execute([op, i]) {
      const task = tasks[i];
      switch (op) {
        case "begin": turn = a.beginTurn(); break;
        case "end": a.endTurn(turn); turn = null; break;
        case "start": tasks[i] = fenceLive(a, turn, 17 + i); break;
        case "suspend": {
          const ticket = a.suspendStack(turn, task?.e);
          task.ticket = ticket; break;
        }
        case "resume": {
          const actual = a.resumeStack(turn, task?.ticket);
          assert.equal(actual, task.e); break;
        }
        case "cancel": a.cancelStack(turn, task?.e); tasks[i] = null; break;
        case "finish":
          a.popStackFrame(turn, task?.e, task?.f);
          a.finishStack(turn, task.e);
          tasks[i] = null; break;
        default: assert.fail("unknown model action");
      }
    }
    for (const action of path) {
      const next = transition(state, action);
      assert.notEqual(next, null);
      execute(action);
      state = next;
      checkState(a, turn, tasks, state);
    }
    if (expected === null) {
      // Only a concrete arena authority denial counts, not an incidental
      // harness TypeError, assertion, or unrelated runtime exception.
      assert.throws(() => execute(edge), {
        name: "Error",
        message: /^(actor already admitted|actor turn authority required|actor stack already active|active actor stack execution authority required|actor stack execution must suspend or finish before endTurn|foreign, stale or consumed actor stack resume ticket|actor stack resume requires a new physical turn|foreign or stale actor stack execution)$/
      }, JSON.stringify({state, edge}));
      checkState(a, turn, tasks, state);
    } else {
      execute(edge);
      checkState(a, turn, tasks, expected);
    }
    // Clean up every concrete replay, including denied operations.
    if (turn === null) turn = a.beginTurn();
    for (const task of tasks) if (task) a.cancelStack(turn, task.e);
    a.endTurn(turn);
    a.retire();
    assert.equal(a.stackExecutionCount, 0);
    assert.equal(a.stackBytesInUse, 0);
  }
  const queue = [{state: initial, path: []}];
  const seen = new Set([key(initial)]);
  let accepted = 0, denied = 0;
  for (let i = 0; i < queue.length; i++) {
    const {state, path} = queue[i];
    for (const edge of actions) {
      // The test harness names two slots: starting in an already occupied
      // slot would create a third logical execution, outside this model.
      if (edge[0] === "start" && state[edge[1] + 1] !== "0") continue;
      const next = transition(state, edge);
      replay(path, edge, next);
      if (next === null) { denied++; continue; }
      accepted++;
      if (!seen.has(key(next))) {
        seen.add(key(next));
        queue.push({state: next, path: [...path, edge]});
      }
    }
  }
  assert.equal(seen.size, 19);
  assert.equal(accepted, 59);
  assert.equal(denied, 143);
});


// Bounded history refinement: the state-only model above quotients away
// ticket identities. Retain every issued ticket and turn across repeated
// suspensions, terminal dispositions and actor incarnation reuse.
test("frame authority history remains fenced across repeated suspension epochs", () => {
  for (const disposition of ["finish", "cancel", "retire-pinned"]) {
    const a = arena(2301), foreign = arena(2301);
    const foreignTurn = foreign.beginTurn();
    let turn = a.beginTurn();
    const execution = a.startStack(turn), frame = a.pushStackFrame(turn, execution, 4);
    const history = [], turns = [];
    const target = new Uint8Array(4);
    for (let epoch = 0; epoch < 4; epoch++) {
      const value = Uint8Array.of(42, epoch, 7, 9);
      a.writeStackFrame(turn, execution, frame, value);
      const ticket = a.suspendStack(turn, execution);
      assert.ok(!history.includes(ticket), "each suspension must issue fresh authority");
      assert.throws(() => a.resumeStack(turn, ticket), /requires a new physical turn/);
      for (const old of history)
        assert.throws(() => a.resumeStack(turn, old), /foreign, stale or consumed/);
      for (const oldTurn of turns)
        assert.throws(() => a.resumeStack(oldTurn, ticket), /actor turn authority required/);
      assert.throws(() => foreign.resumeStack(foreignTurn, ticket), /foreign, stale or consumed/);
      assert.equal(a.stackExecutionCount, 1);
      assert.equal(a.stackBytesInUse, 4);
      history.push(ticket);
      turns.push(turn);
      a.endTurn(turn);
      turn = a.beginTurn();
      assert.throws(() => a.resumeStack(turns.at(-1), ticket), /actor turn authority required/);
      assert.equal(a.resumeStack(turn, ticket), execution);
      a.readStackFrameInto(turn, execution, frame, target);
      assert.deepEqual(target, value);
    }
    if (disposition === "finish") {
      a.popStackFrame(turn, execution, frame);
      a.finishStack(turn, execution);
    } else if (disposition === "cancel") {
      history.push(a.suspendStack(turn, execution));
      a.cancelStack(turn, execution);
    } else {
      const pin = a.pinLifetime(turn);
      history.push(a.suspendStack(turn, execution));
      a.endTurn(turn);
      a.retire();
      assert.throws(() => a.beginTurn(), /retired/);
      assert.equal(a.stackBytesInUse, 4);
      a.releaseLifetimePin(pin);
      a.releaseLifetimePin(pin);
      turn = null;
    }
    if (turn !== null) {
      for (const old of history)
        assert.throws(() => a.resumeStack(turn, old), /foreign, stale or consumed/);
      a.endTurn(turn);
      a.retire();
    }
    assert.equal(a.stackExecutionCount, 0);
    assert.equal(a.stackBytesInUse, 0);
    foreign.endTurn(foreignTurn);
    foreign.retire();
    const next = arena(2301, 2), fresh = next.beginTurn();
    for (const old of history)
      assert.throws(() => next.resumeStack(fresh, old), /foreign, stale or consumed/);
    assert.throws(() => next.cancelStack(fresh, execution), /foreign or stale/);
    const nextExecution = next.startStack(fresh);
    const nextFrame = next.pushStackFrame(fresh, nextExecution, 4);
    next.readStackFrameInto(fresh, nextExecution, nextFrame, target);
    assert.deepEqual(target, new Uint8Array(4));
    next.cancelStack(fresh, nextExecution);
    next.endTurn(fresh);
    next.retire();
    assert.equal(next.stackBytesInUse, 0);
  }
});
