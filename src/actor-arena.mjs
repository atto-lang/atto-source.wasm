import {copyPrivateBytes, copyPrivateBytesInto, refreshPrivateMemoryView} from "./actor-frame-bytes.mjs";
import {createMultiPoolReservationLedger} from "./multi-pool-reservation-ledger-v1.mjs";

// Host-only experimental actor-owned region. NOT attached to a guest module.
// Every SHARED actor retains a private arena; ActorRef never grants heap access.
// Guest source arena lowering and shared-domain regions are separate gates.
const PAGE = 65536;
const MAX_HANDLES = 4096;
// Provisional host-runtime quotas, NOT a compiled guest stack ABI.
const MAX_STACK_EXECUTIONS = 8;
const MAX_STACK_FRAMES = 64;

const kinds = new Set(["shared", "private", "untrusted"]);
const typedArrayProto = Object.getPrototypeOf(Uint8Array.prototype);
const nativeBuffer = Object.getOwnPropertyDescriptor(typedArrayProto, "buffer").get;
const nativeByteLength = Object.getOwnPropertyDescriptor(typedArrayProto, "byteLength").get;
// Capture byte operations before untrusted or plugin code can mutate globals.
// A no-op monkeypatch of .fill must never bypass actor-memory zeroization.
const trustedBytes = Uint8Array;
const trustedApply = Reflect.apply;
const trustedFill = Uint8Array.prototype.fill;
const trustedSet = Uint8Array.prototype.set;
const trustedArrayPush = Array.prototype.push;
const trustedArrayPop = Array.prototype.pop;
const trustedWasmMemory = WebAssembly.Memory;
const trustedFreeze = Object.freeze;
const trustedSetPrototypeOf = Object.setPrototypeOf;
const trustedSafeInteger = Number.isSafeInteger;
const trustedSetHas = Set.prototype.has;
const trustedWeakMapHas = WeakMap.prototype.has;
// Dense private lists with no inherited numeric setters or species callbacks.
const privateList = () => trustedSetPrototypeOf([], null);
const trustedMap = Map;
const trustedWeakMap = WeakMap;
const trustedMapGet = Map.prototype.get;
const trustedMapSet = Map.prototype.set;
const trustedMapDelete = Map.prototype.delete;
const trustedMapClear = Map.prototype.clear;
const trustedMapForEach = Map.prototype.forEach;
const trustedMapSize = Object.getOwnPropertyDescriptor(Map.prototype, "size").get;
const trustedWeakMapGet = WeakMap.prototype.get;
const trustedWeakMapSet = WeakMap.prototype.set;
const trustedWeakMapDelete = WeakMap.prototype.delete;
// Native internal-slot checks work across realms without Node-specific modules.
const nativeTypedArrayTag = Object.getOwnPropertyDescriptor(typedArrayProto, Symbol.toStringTag).get;
const nativeArrayBufferByteLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength").get;
const trustedIsUint8Array = value => {
  try { return trustedApply(nativeTypedArrayTag, value, []) === "Uint8Array"; }
  catch { return false; }
};
const trustedIsSharedArrayBuffer = value => {
  try { trustedApply(nativeArrayBufferByteLength, value, []); return false; }
  catch { return true; }
};
const trustedObjectIs = Object.is;
const trustedBigInt = BigInt;
const trustedNumber = Number;
const trustedMemoryBuffer = Object.getOwnPropertyDescriptor(
  WebAssembly.Memory.prototype, "buffer").get;
const ownedBytes = memory => new trustedBytes(trustedApply(trustedMemoryBuffer, memory, []));
const scrub = (bytes, start = 0, end = trustedApply(nativeByteLength, bytes, [])) =>
  trustedApply(trustedFill, bytes, [0, start, end]);

// Opt-in trusted host budget for logical ownership of fixed Wasm pages.
// Pool 0: main backing pages; pool 1: stack backing pages. These charges
// are NOT physical allocator/RSS receipts: WebAssembly.Memory is GC-managed.
// A budget can be shared by actors in one event-loop domain. Only factory
// objects are accepted; reserve/refund authority is private to this module.
const backingBudgets = new trustedWeakMap();
export function createActorBackingBudget(rootPages, stackPages, slots = 64) {
  const ledger = createMultiPoolReservationLedger([rootPages, stackPages], slots);
  const budget = trustedFreeze({snapshot: () => ledger.snapshot()});
  trustedApply(trustedWeakMapSet, backingBudgets, [budget, ledger]);
  return budget;
}
function refundBacking(ledger, receipt) {
  if (receipt !== null && !ledger.acknowledgeReclaim(receipt))
    throw new Error("actor backing budget acknowledgement failed");
}
function allocateBacking(ledger, pages, stack) {
  const receipt = ledger === null ? null : ledger.reserve(
    stack ? [null, trustedBigInt(pages)] : [trustedBigInt(pages), null]);
  if (ledger !== null && receipt === null) throw new RangeError("actor backing budget exhausted");
  let memory = null;
  try {
    memory = new trustedWasmMemory({initial: pages, maximum: pages});
    return {memory, byteView: ownedBytes(memory), backingReceipt: receipt};
  } catch (error) {
    // If scrubbing itself fails, retain the debit rather than report a refund.
    if (memory !== null) scrub(ownedBytes(memory));
    memory = null;
    refundBacking(ledger, receipt);
    throw error;
  }
}

// Host-only Option shape; not a guest Option<T> object or a borrowed view.
const NO_RANGE = Object.freeze({kind: "None"});
function strictIndex(value, label) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && trustedSafeInteger(value) &&
      !trustedObjectIs(value, -0)) return trustedBigInt(value);
  throw new TypeError(label + " requires an exact integer");
}

export class ActorArena {
  #memory;
  #backingLedger = null;
  #backingReceipt = null;
  #byteView = null;
  #actor;
  #incarnation;
  #turn = null;
  #handles = new trustedWeakMap();
  #scratch = new trustedWeakMap();
  // Issued lifetime-only leases keep the backing memory reachable until the
  // last async/FFI/IO owner acknowledges retirement. They grant no byte access.
  #lifetimePins = new trustedWeakMap();
  // Actor-owned, bounded managed frame stacks. A distinct, non-shared
  // WebAssembly.Memory belongs to each logical execution. Never expose it.
  // This does not replace the engine's native WebAssembly call stack.
  #stackExecutions = new trustedMap();
  #stackFrames = new trustedWeakMap();
  #stackResumeTickets = new trustedWeakMap();
  #activeStack = null;
  #pendingLifetimePins = 0;
  #persistentTop = 0;
  #scratchTop = 0;
  #persistentCount = 0;
  #scratchCount = 0;
  #freePersistent = privateList();
  #closed = false;

  constructor({actorId, incarnation, kind = "shared", backingBudget = null} = {}) {
    if (!trustedSafeInteger(actorId) || actorId <= 0 ||
        !trustedSafeInteger(incarnation) || incarnation <= 0 ||
        !trustedApply(trustedSetHas, kinds, [kind])) throw new TypeError("invalid actor arena owner");
    if (backingBudget !== null) {
      this.#backingLedger = trustedApply(trustedWeakMapGet, backingBudgets, [backingBudget]);
      if (this.#backingLedger === undefined) throw new TypeError("invalid actor backing budget");
    }
    this.#actor = actorId;
    this.#incarnation = incarnation;
    // Fixed, bounded linear memory; one 64-KiB persistent and one scratch page.
    // Never exported to guest code. JS GC still controls physical release.
    const backing = allocateBacking(this.#backingLedger, 2, false);
    this.#memory = backing.memory;
    this.#byteView = backing.byteView;
    this.#backingReceipt = backing.backingReceipt;
  }

  get actorId() { return this.#actor; }
  get incarnation() { return this.#incarnation; }
  get retired() { return this.#closed; }
  get pendingLifetimePins() { return this.#pendingLifetimePins; }

  get stackExecutionCount() { return trustedApply(trustedMapSize, this.#stackExecutions, []); }
  get stackBytesInUse() {
    let bytes = 0;
    trustedApply(trustedMapForEach, this.#stackExecutions, [stack => { bytes += stack.top; }]);
    return bytes;
  }

  #refreshBacking() {
    // WebAssembly.Memory.grow(0) may detach the *existing* ArrayBuffer even
    // when initial === maximum. A stale cached view silently has byteLength
    // zero and can skip security scrubbing. The native descriptor cannot be
    // replaced by later host monkeypatches. The common no-grow path creates
    // no fresh typed-array wrapper.
    const actual = trustedApply(trustedMemoryBuffer, this.#memory, []);
    if (trustedApply(nativeBuffer, this.#byteView, []) !== actual) {
      this.#byteView = new trustedBytes(actual);
    }
    return this.#byteView;
  }

  #bytes() {
    if (this.#closed) throw new Error("actor arena retired");
    return this.#refreshBacking();
  }

  #requireTurn(token) {
    this.#bytes();
    if (token === null || token !== this.#turn) {
      throw new Error("actor turn authority required");
    }
  }

  beginTurn() {
    this.#bytes();
    if (this.#turn !== null) throw new Error("actor already admitted");
    const turn = trustedFreeze({});
    this.#turn = turn;
    return turn;
  }

  endTurn(turn) {
    this.#requireTurn(turn);
    // A logical call chain must explicitly suspend or finish before its
    // physical carrier turn can be reissued to another actor.
    if (this.#activeStack !== null) {
      throw new Error("actor stack execution must suspend or finish before endTurn");
    }

    scrub(this.#bytes(), PAGE, PAGE + this.#scratchTop);
    this.#scratchTop = 0;
    this.#scratchCount = 0;
    this.#scratch = new trustedWeakMap();
    this.#turn = null;
  }

  // Acquire during an admitted physical turn, before publishing external work.
  // Callback completions may release the lease off-turn, including after STOP.
  pinLifetime(turn) {
    this.#requireTurn(turn);
    if (this.#pendingLifetimePins >= MAX_HANDLES) {
      throw new RangeError("actor arena lifetime pin quota exhausted");
    }
    const pin = trustedFreeze({});
    trustedApply(trustedWeakMapSet, this.#lifetimePins, [pin, true]);
    ++this.#pendingLifetimePins;
    return pin;
  }

  releaseLifetimePin(pin) {
    if (!trustedApply(trustedWeakMapHas, this.#lifetimePins, [pin])) {
      throw new Error("foreign or unissued actor arena lifetime pin");
    }
    if (!trustedApply(trustedWeakMapGet, this.#lifetimePins, [pin])) return; // idempotent release
    trustedApply(trustedWeakMapSet, this.#lifetimePins, [pin, false]);
    --this.#pendingLifetimePins;
    if (this.#closed && this.#pendingLifetimePins === 0) {
      this.#finishRetirement();
    }
  }

  #finishRetirement() {
    // Scrub the live backing, even if grow(0) detached a cached view.
    if (this.#memory !== null) {
      scrub(this.#refreshBacking());
      this.#byteView = null;
      this.#memory = null;
    }
    refundBacking(this.#backingLedger, this.#backingReceipt);
    this.#backingReceipt = null;
    trustedApply(trustedMapForEach, this.#stackExecutions, [stack => {
      if (stack.memory !== null) {
        scrub(this.#stackBytes(stack));
        stack.memory = null;
        stack.byteView = null;
      }
      refundBacking(this.#backingLedger, stack.backingReceipt);
      stack.backingReceipt = null;
    }]);
    trustedApply(trustedMapClear, this.#stackExecutions, []);
    this.#stackFrames = new trustedWeakMap();
    this.#stackResumeTickets = new trustedWeakMap();
    this.#activeStack = null;
  }

  #alloc(turn, length, scratch) {
    this.#requireTurn(turn);
    if (!trustedSafeInteger(length) || length <= 0 || length > PAGE)
      throw new RangeError("invalid arena allocation length");
    if ((scratch ? this.#scratchCount : this.#persistentCount) >= MAX_HANDLES)
      throw new RangeError("actor arena handle quota exhausted");
    let offset, freeIndex = -1, replacement = null;
    if (scratch) {
      if (length > PAGE - this.#scratchTop) throw new RangeError("actor arena quota exhausted");
      offset = PAGE + this.#scratchTop;
    } else {
      for (let i = 0; i < this.#freePersistent.length; ++i) {
        if (this.#freePersistent[i].length >= length) { freeIndex = i; break; }
      }
      if (freeIndex !== -1) {
        const segment = this.#freePersistent[freeIndex];
        offset = segment.offset;
        // Prepare removal before any state publication. Array.splice would
        // consult mutable constructor/species even if the method is captured.
        if (segment.length === length) {
          replacement = privateList();
          for (let i = 0; i < this.#freePersistent.length; ++i)
            if (i !== freeIndex) replacement[replacement.length] = this.#freePersistent[i];
        }
      } else {
        if (length > PAGE - this.#persistentTop) throw new RangeError("actor arena quota exhausted");
        offset = this.#persistentTop;
      }
    }
    const handle = trustedFreeze({});
    const slot = {offset, length};
    scrub(this.#bytes(), offset, offset + length);
    trustedApply(trustedWeakMapSet, scratch ? this.#scratch : this.#handles, [handle, slot]);
    // Commit only after preparation, zeroing and opaque registration succeed.
    if (scratch) {
      this.#scratchTop += length;
      ++this.#scratchCount;
    } else {
      if (replacement !== null) this.#freePersistent = replacement;
      else if (freeIndex !== -1) {
        const segment = this.#freePersistent[freeIndex];
        segment.offset += length;
        segment.length -= length;
      } else this.#persistentTop += length;
      ++this.#persistentCount;
    }
    return handle;
  }

  allocPersistent(turn, length) { return this.#alloc(turn, length, false); }
  allocScratch(turn, length) { return this.#alloc(turn, length, true); }

  dropPersistent(turn, handle) {
    this.#requireTurn(turn);
    const entry = trustedApply(trustedWeakMapGet, this.#handles, [handle]);
    if (!entry) throw new Error("foreign, stale or scratch arena handle");
    // Existing segments are sorted and disjoint. Build a fresh coalesced
    // list using only own dense indexes; never invoke sort/splice/species.
    const planned = privateList();
    const append = segment => {
      const prior = planned.length === 0 ? null : planned[planned.length - 1];
      if (prior !== null && prior.offset + prior.length === segment.offset)
        prior.length += segment.length;
      else planned[planned.length] = {offset: segment.offset, length: segment.length};
    };
    let inserted = false;
    for (let i = 0; i < this.#freePersistent.length; ++i) {
      const segment = this.#freePersistent[i];
      if (!inserted && entry.offset < segment.offset) { append(entry); inserted = true; }
      append(segment);
    }
    if (!inserted) append(entry);
    // A coalesced free suffix touching the high-water mark is contiguous
    // with the unused page tail. Reclaim it during planning, not before
    // scrubbing and invalidating the dropped handle.
    let nextTop = this.#persistentTop;
    const last = planned[planned.length - 1];
    if (last.offset + last.length === nextTop) {
      nextTop = last.offset;
      trustedApply(trustedArrayPop, planned, []);
    }
    scrub(this.#bytes(), entry.offset, entry.offset + entry.length);
    trustedApply(trustedWeakMapDelete, this.#handles, [handle]);
    --this.#persistentCount;
    this.#persistentTop = nextTop;
    this.#freePersistent = planned;
  }

  #slot(turn, handle) {
    this.#requireTurn(turn);
    const entry = trustedApply(trustedWeakMapGet, this.#handles, [handle]) ??
      trustedApply(trustedWeakMapGet, this.#scratch, [handle]);
    if (!entry) throw new Error("foreign or stale arena handle");
    return entry;
  }

  // A caller-owned destination avoids allocating a JS copy for each read.
  // The arena never publishes its live backing view.
  readInto(turn, handle, destination) {
    const {offset, length} = this.#slot(turn, handle);
    this.#requireExternalBytes(destination, length);
    const src = this.#bytes();
    // Copy directly, avoiding the temporary subarray wrapper of .set().
    for (let i = 0; i < length; ++i) destination[i] = src[offset + i];
  }

  read(turn, handle) {
    const {offset, length} = this.#slot(turn, handle);
    return copyPrivateBytes(this.#bytes(), offset, length);
  }

  #requireExternalBytes(data, length) {
    // Native internal slots prevent instance property overrides from
    // changing precise length and shared-memory admission checks.
    if (!trustedIsUint8Array(data) || trustedApply(nativeByteLength, data, []) !== length) {
      throw new TypeError("arena copy requires exact-size Uint8Array");
    }
    const backing = trustedApply(nativeBuffer, data, []);
    if (trustedIsSharedArrayBuffer(backing)) {
      throw new TypeError("arena copy rejects shared backing memory");
    }
    // A trusted host must not smuggle another view of this arena's backing
    // into the copy API. This is not protection against arbitrary JS host
    // code, but fences accidental self-alias and authority confusion.
    if (backing === trustedApply(nativeBuffer, this.#bytes(), [])) {
      throw new TypeError("arena copy rejects private backing alias");
    }
  }

  // Recoverable bounds check for an actor-owned byte span. The exact physical
  // turn and unforgeable allocation handle are checked EVEN on a missing
  // index. A hit returns an owned copy, never a retained alias into Wasm.
  tryReadBytes(turn, handle, start, count) {
    const {offset, length} = this.#slot(turn, handle);
    const i = strictIndex(start, "slice start");
    const n = strictIndex(count, "slice length");
    if (i < 0n || n < 0n || i > trustedBigInt(length) ||
        n > trustedBigInt(length) - i) return NO_RANGE;
    const lower = offset + trustedNumber(i);
    const countBytes = trustedNumber(n);
    // The frame copy helper deliberately rejects zero-length copies; the
    // optional span API instead admits an empty owned result at a valid bound.
    const value = countBytes === 0
      ? new trustedBytes(0)
      : copyPrivateBytes(this.#bytes(), lower, countBytes);
    return trustedFreeze({kind: "Some", value});
  }

  write(turn, handle, data) {
    const {offset, length} = this.#slot(turn, handle);
    this.#requireExternalBytes(data, length);
    trustedApply(trustedSet, this.#bytes(), [data, offset]);
  }

  // Host-only primitive for prospective std.buffer OwnedBytes lowering.
  // Calls are scoped to the current actor turn and issued private handles.
  // No byte view or host pointer escapes; this is NOT .atto guest compilation.
  readUnsigned(turn, handle, relativeOffset, width, endian) {
    const slot = this.#slot(turn, handle);
    if (width !== 1 && width !== 2 && width !== 4)
      throw new RangeError("invalid unsigned byte width");
    if (endian !== "le" && endian !== "be")
      throw new TypeError("explicit byte order required");
    if (!trustedSafeInteger(relativeOffset) || relativeOffset < 0 ||
        width > slot.length || relativeOffset > slot.length - width)
      throw new RangeError("byte range out of bounds");
    const bytes = this.#bytes();
    let result = 0;
    for (let i = 0; i < width; i++) {
      const shift = 8 * (endian === "le" ? i : width - 1 - i);
      result += bytes[slot.offset + relativeOffset + i] * 2 ** shift;
    }
    return result; // always integer <= 4294967295; no JS signed32 coercion
  }

  writeUnsigned(turn, handle, relativeOffset, width, value, endian) {
    const slot = this.#slot(turn, handle);
    if (width !== 1 && width !== 2 && width !== 4)
      throw new RangeError("invalid unsigned byte width");
    if (endian !== "le" && endian !== "be")
      throw new TypeError("explicit byte order required");
    if (!trustedSafeInteger(relativeOffset) || relativeOffset < 0 ||
        width > slot.length || relativeOffset > slot.length - width)
      throw new RangeError("byte range out of bounds");
    const max = 2 ** (8 * width) - 1;
    if (!trustedSafeInteger(value) || value < 0 || value > max)
      throw new RangeError("unsigned byte value out of range");
    // All validation is before the first byte store. No borrowing, I/O, or
    // suspension; this owns the physical WebAssembly.Memory region.
    const bytes = this.#bytes();
    for (let i = 0; i < width; i++) {
      const shift = 8 * (endian === "le" ? i : width - 1 - i);
      bytes[slot.offset + relativeOffset + i] =
        Math.floor(value / (2 ** shift)) % 256;
    }
  }

  // Host compiler/scheduler primitive. One private 64-KiB frame backing
  // per live logical execution (max eight per actor). Compiler lowering must
  // explicitly materialize locals/roots here; Wasm engine frames are separate.
  startStack(turn) {
    this.#requireTurn(turn);
    if (this.#activeStack !== null) throw new Error("actor stack already active");
    if (trustedApply(trustedMapSize, this.#stackExecutions, []) >= MAX_STACK_EXECUTIONS) {
      throw new RangeError("actor stack execution quota exhausted");
    }
    const execution = trustedFreeze({});
    const frames = privateList();
    const stack = allocateBacking(this.#backingLedger, 1, true);
    stack.top = 0; stack.frames = frames; stack.suspension = null; stack.suspendedTurn = null;
    try {
      trustedApply(trustedMapSet, this.#stackExecutions, [execution, stack]);
    } catch (error) {
      scrub(stack.byteView);
      stack.memory = null; stack.byteView = null;
      refundBacking(this.#backingLedger, stack.backingReceipt);
      stack.backingReceipt = null;
      throw error;
    }
    this.#activeStack = execution;
    return execution;
  }

  #stackBytes(stack) {
    stack.byteView = refreshPrivateMemoryView(stack.memory, stack.byteView);
    return stack.byteView;
  }

  #requireStack(turn, execution) {
    this.#requireTurn(turn);
    const stack = trustedApply(trustedMapGet, this.#stackExecutions, [execution]);
    if (!stack || this.#activeStack !== execution) {
      throw new Error("active actor stack execution authority required");
    }
    return stack;
  }

  pushStackFrame(turn, execution, length) {
    const stack = this.#requireStack(turn, execution);
    if (!trustedSafeInteger(length) || length <= 0 || length > PAGE) {
      throw new RangeError("invalid actor stack frame length");
    }
    if (stack.frames.length >= MAX_STACK_FRAMES) {
      throw new RangeError("actor stack frame quota exhausted");
    }
    if (length > PAGE - stack.top) {
      throw new RangeError("actor stack byte quota exhausted");
    }
    const frame = trustedFreeze({});
    const offset = stack.top;
    scrub(this.#stackBytes(stack), offset, offset + length);
    trustedApply(trustedWeakMapSet, this.#stackFrames, [frame, {execution, offset, length}]);
    trustedApply(trustedArrayPush, stack.frames, [frame]);
    stack.top += length;
    return frame;
  }

  #topStackFrame(turn, execution, frame) {
    const stack = this.#requireStack(turn, execution);
    const slot = trustedApply(trustedWeakMapGet, this.#stackFrames, [frame]);
    if (!slot || slot.execution !== execution ||
        (stack.frames.length === 0 ||
         stack.frames[stack.frames.length - 1] !== frame)) {
      throw new Error("foreign, stale or non-top actor stack frame");
    }
    return {stack, slot};
  }

  readStackFrame(turn, execution, frame) {
    const {stack, slot} = this.#topStackFrame(turn, execution, frame);
    return copyPrivateBytes(this.#stackBytes(stack), slot.offset, slot.length);
  }

  // Caller-owned destination: no per-read allocation of a result buffer.
  readStackFrameInto(turn, execution, frame, destination) {
    const {stack, slot} = this.#topStackFrame(turn, execution, frame);
    copyPrivateBytesInto(this.#stackBytes(stack), slot.offset, slot.length, destination);
  }

  writeStackFrame(turn, execution, frame, data) {
    const {stack, slot} = this.#topStackFrame(turn, execution, frame);
    if (!trustedIsUint8Array(data) ||
        trustedApply(nativeByteLength, data, []) !== slot.length) {
      throw new TypeError("actor stack write requires exact-size Uint8Array");
    }
    if (trustedIsSharedArrayBuffer(trustedApply(nativeBuffer, data, []))) {
      throw new TypeError("actor stack write rejects shared backing memory");
    }
    trustedApply(trustedSet, this.#stackBytes(stack), [data, slot.offset]);
  }

  popStackFrame(turn, execution, frame) {
    const {stack, slot} = this.#topStackFrame(turn, execution, frame);
    scrub(this.#stackBytes(stack), slot.offset, slot.offset + slot.length);
    trustedApply(trustedArrayPop, stack.frames, []);
    stack.top = slot.offset;
    trustedApply(trustedWeakMapDelete, this.#stackFrames, [frame]);
  }

  suspendStack(turn, execution) {
    const stack = this.#requireStack(turn, execution);
    const ticket = trustedFreeze({});
    stack.suspension = ticket;
    stack.suspendedTurn = turn;
    trustedApply(trustedWeakMapSet, this.#stackResumeTickets, [ticket, execution]);
    this.#activeStack = null;
    return ticket;
  }

  resumeStack(turn, ticket) {
    this.#requireTurn(turn);
    if (this.#activeStack !== null) throw new Error("actor stack already active");
    const execution = trustedApply(trustedWeakMapGet, this.#stackResumeTickets, [ticket]);
    const stack = trustedApply(trustedMapGet, this.#stackExecutions, [execution]);
    if (!stack || stack.suspension !== ticket) {
      throw new Error("foreign, stale or consumed actor stack resume ticket");
    }
    // A receipt must cross an actual physical carrier release. Refusal
    // does not consume the receipt; a later admitted turn may resume it.
    if (stack.suspendedTurn === turn) {
      throw new Error("actor stack resume requires a new physical turn");
    }
    trustedApply(trustedWeakMapDelete, this.#stackResumeTickets, [ticket]);
    stack.suspension = null;
    stack.suspendedTurn = null;
    this.#activeStack = execution;
    return execution;
  }

  #clearStack(execution, stack) {
    scrub(this.#stackBytes(stack));
    for (let i = 0; i < stack.frames.length; ++i) {
      trustedApply(trustedWeakMapDelete, this.#stackFrames, [stack.frames[i]]);
    }
    if (stack.suspension !== null) trustedApply(trustedWeakMapDelete, this.#stackResumeTickets, [stack.suspension]);
    stack.memory = null;
    stack.byteView = null;
    refundBacking(this.#backingLedger, stack.backingReceipt);
    stack.backingReceipt = null;
    stack.suspension = null;
    stack.suspendedTurn = null;
    trustedApply(trustedMapDelete, this.#stackExecutions, [execution]);
    if (this.#activeStack === execution) this.#activeStack = null;
  }

  finishStack(turn, execution) {
    const stack = this.#requireStack(turn, execution);
    if (stack.frames.length !== 0) {
      throw new Error("actor stack must unwind all frames before finish");
    }
    this.#clearStack(execution, stack);
  }

  cancelStack(turn, execution) {
    this.#requireTurn(turn);
    const stack = trustedApply(trustedMapGet, this.#stackExecutions, [execution]);
    if (!stack) throw new Error("foreign or stale actor stack execution");
    // A suspended sibling owns independent backing and may be canceled
    // during another invocation's turn. Never clear that active invocation.
    if (this.#activeStack !== execution && stack.suspension === null) {
      throw new Error("actor stack cancellation requires active or suspended execution");
    }
    // Revoke only this execution's resume ticket and frame leases.
    this.#clearStack(execution, stack);
  }

  retire() {
    // A previously failed scrub may be retried, but authority never reopens.
    if (this.#closed) {
      if (this.#pendingLifetimePins === 0) this.#finishRetirement();
      return;
    }
    if (this.#turn !== null) throw new Error("active actor turn blocks retirement");
    // Logical retirement fences all future guest operations before waiting
    // for external owners. Physical guest-byte scrubbing follows the last pin.
    this.#closed = true;
    this.#handles = new trustedWeakMap();
    this.#scratch = new trustedWeakMap();
    this.#persistentCount = this.#scratchCount = 0;
    this.#freePersistent = privateList();
    if (this.#pendingLifetimePins === 0) this.#finishRetirement();
  }
}
