// Trusted single-agent host adapter; not a guest ABI, transferable capability,
// shared-memory synchronization primitive, or zero-GC/real-time guarantee.
import {ScopedControlRef32Table, CONTROL_REF32_GENERATION_LIMIT} from './control-ref32-v1.mjs';

// Trusted synchronous host only: ordinary Uint8Array inputs are copied into
// opaque, one-shot source tokens. No shared backing or raw source escapes.
// JS engine OOM or hostile mutation of built-in intrinsics is outside scope.
const promotion_sources = new WeakMap();
export function make_promotion_source(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 ||
      (typeof SharedArrayBuffer !== 'undefined' && bytes.buffer instanceof SharedArrayBuffer))
    throw new RangeError('E_TEMPORAL_SOURCE');
  const source = Object.freeze({});
  promotion_sources.set(source, new Uint8Array(bytes));
  return source;
}
export function promotion_source_bytes(source) {
  const bytes = promotion_sources.get(source);
  if (bytes === undefined) throw new RangeError('E_TEMPORAL_SOURCE');
  return new Uint8Array(bytes);
}

export class TemporalControlRef32Table {
  #table; #slots = new Set(); #leases = new WeakMap();
  #open = true; #used = 0; #active = 0; #budget; #loan_cap;
  constructor(capacity, byte_budget, loan_capacity, generation_limit = CONTROL_REF32_GENERATION_LIMIT) {
    if (!Number.isSafeInteger(byte_budget) || byte_budget < 1 ||
        !Number.isSafeInteger(loan_capacity) || loan_capacity < 1)
      throw new RangeError('E_TEMPORAL_CONFIG');
    this.#table = new ScopedControlRef32Table(capacity, generation_limit);
    this.#budget = byte_budget;
    this.#loan_cap = loan_capacity;
  }
  #require_open() {
    if (!this.#open) throw new RangeError('E_TEMPORAL_CLOSED');
  }
  allocate(bytes) { return this.#allocate(bytes, null); }
  promote_bytes(source) {
    const input = promotion_sources.get(source);
    if (input === undefined) throw new RangeError('E_TEMPORAL_SOURCE');
    const ticket = this.#allocate(input.length, input);
    promotion_sources.delete(source);
    return ticket;
  }
  #allocate(bytes, input) {
    this.#require_open();
    if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > this.#budget - this.#used)
      throw new RangeError('E_TEMPORAL_BUDGET');
    // Trusted single-agent synchronous path: reject full/exhausted slots
    // before allocating backing bytes. issue() repeats its own admission check.
    this.#table.require_issue_capacity();
    const slot = {bytes:new Uint8Array(bytes), ticket:null, readers:0, writer:false, draining:false};
    if (input !== null) slot.bytes.set(input);
    slot.ticket = this.#table.issue(slot);
    this.#slots.add(slot);
    this.#used += bytes;
    return slot.ticket;
  }
  #live(ticket) {
    const slot = this.#table.resolve(ticket);
    if (slot.draining) throw new RangeError('E_TEMPORAL_DRAINING');
    return slot;
  }
  acquire(ticket, mode) {
    this.#require_open();
    if (mode !== 'read' && mode !== 'write') throw new RangeError('E_TEMPORAL_MODE');
    const slot = this.#live(ticket);
    if (this.#active >= this.#loan_cap) throw new RangeError('E_TEMPORAL_LOAN_CAP');
    if (slot.writer || (mode === 'write' && slot.readers !== 0))
      throw new RangeError('E_TEMPORAL_CONFLICT');
    const lease = Object.freeze({});
    this.#leases.set(lease, {slot,mode});
    if (mode === 'write') slot.writer = true; else slot.readers++;
    this.#active++;
    return lease;
  }
  // Synchronous host lexical loan scope. The body receives a restricted
  // revocable view, not the raw ticket or lease; no cleanup on a later turn.
  // Async/thenable results are rejected; already scheduled code cannot use
  // the view after this call returns. Trusted host callbacks only.
  with_loan(ticket, mode, body) {
    if (typeof body !== 'function') throw new TypeError('E_TEMPORAL_BODY');
    const lease = this.acquire(ticket, mode);
    try {
      const view = Object.freeze({
        read: offset => this.read(lease, offset),
        write: (offset, byte) => this.write(lease, offset, byte)
      });
      const result = body(view);
      if (result !== null && (typeof result === 'object' || typeof result === 'function')) {
        // Observe actual native Promise rejection without invoking an arbitrary
        // thenable's then method (which could run user code synchronously).
        // The intrinsic accepts cross-realm Promises as well. Trusted built-ins
        // and ordinary Promise species are part of this host-only contract.
        let native = false;
        try {
          Promise.prototype.then.call(result, undefined, () => {});
          native = true;
        } catch { /* Not an ordinary native Promise; inspect then below. */ }
        if (native || typeof result.then === 'function')
          throw new TypeError('E_TEMPORAL_ASYNC_SCOPE');
      }
      return result;
    } finally {
      this.release(lease);
    }
  }
  #lease(lease) {
    const record = this.#leases.get(lease);
    if (record === undefined) throw new RangeError('E_TEMPORAL_AUTHORITY');
    return record;
  }
  #offset(slot, offset) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset >= slot.bytes.length)
      throw new RangeError('E_TEMPORAL_BOUNDS');
    return offset;
  }
  read(lease, offset) {
    const {slot} = this.#lease(lease);
    return slot.bytes[this.#offset(slot, offset)];
  }
  write(lease, offset, byte) {
    const {slot,mode} = this.#lease(lease);
    if (mode !== 'write') throw new RangeError('E_TEMPORAL_READ_ONLY');
    if (!Number.isSafeInteger(byte) || byte < 0 || byte > 255) throw new RangeError('E_TEMPORAL_BYTE');
    slot.bytes[this.#offset(slot, offset)] = byte;
  }
  #reclaim(slot) {
    if (!slot.draining || slot.readers || slot.writer) throw new Error('E_TEMPORAL_INVARIANT');
    this.#table.release(slot.ticket);
    this.#used -= slot.bytes.length;
    slot.bytes.fill(0);
    slot.bytes = null;
    this.#slots.delete(slot);
    if (!this.#open && this.#slots.size === 0) this.#table.retire();
  }
  release(lease) {
    const {slot,mode} = this.#lease(lease);
    this.#leases.delete(lease);
    if (mode === 'write') slot.writer = false; else slot.readers--;
    this.#active--;
    if (slot.draining && !slot.readers && !slot.writer) this.#reclaim(slot);
  }
  destroy(ticket) {
    this.#require_open();
    const slot = this.#live(ticket);
    slot.draining = true;
    if (!slot.readers && !slot.writer) this.#reclaim(slot);
  }
  stop() {
    if (!this.#open) return;
    this.#open = false;
    for (const slot of this.#slots) {
      slot.draining = true;
      if (!slot.readers && !slot.writer) this.#reclaim(slot);
    }
    if (this.#slots.size === 0) this.#table.retire();
  }
  stats() {
    let draining = 0;
    for (const slot of this.#slots) if (slot.draining) draining++;
    return Object.freeze({phase:this.#open?'open':this.#slots.size?'draining':'retired',
      slots:this.#slots.size, draining, bytes:this.#used, loans:this.#active});
  }
}
// Explicit release is mandatory: a lost lease conservatively blocks reclaim.
// Callers must not pass tickets across agents/workers; no raw buffer escapes.
