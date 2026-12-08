/**
 * Internal control-plane 32-bit storage word. Host-only prototype, not an
 * ActorRef, object address, capability, serializable token or GC guarantee.
 * Binary layout: high 12 bits generation; low 20 bits slot + 1; zero is null.
 * Issuer/domain/epoch/type/lifetime must be authenticated by the caller's
 * trusted runtime metadata before it may dereference any object.
 */
export const CONTROL_REF32_STORAGE_ABI_V1 = 'control_generation12_slot20_v1';
export const CONTROL_REF32_SLOT_BITS = 20;
export const CONTROL_REF32_GENERATION_BITS = 12;
export const CONTROL_REF32_SLOT_LIMIT = 2 ** CONTROL_REF32_SLOT_BITS - 1;
export const CONTROL_REF32_GENERATION_LIMIT = 2 ** CONTROL_REF32_GENERATION_BITS - 1;
const WORD_MAX = 0xffff_ffff;
const SLOT_SCALE = 2 ** CONTROL_REF32_SLOT_BITS;

export function require_control_ref32_abi_v1(requested) {
  if (requested !== CONTROL_REF32_STORAGE_ABI_V1) {
    throw new RangeError('E_CONTROL_REF32_ABI: storage profile mismatch');
  }
}

/** Return an unsigned u32 Number, never a JS signed-bitwise result. */
export function encode_control_ref32_v1(slot_index, generation) {
  if (!Number.isSafeInteger(slot_index) || slot_index < 0 ||
      slot_index >= CONTROL_REF32_SLOT_LIMIT ||
      !Number.isSafeInteger(generation) || generation <= 0 ||
      generation > CONTROL_REF32_GENERATION_LIMIT) {
    throw new RangeError('E_CONTROL_REF32_BITS: invalid slot/generation');
  }
  return generation * SLOT_SCALE + slot_index + 1;
}

/** Decode the bit fields only; does not authenticate owner or live slot. */
export function decode_control_ref32_v1(word) {
  if (!Number.isSafeInteger(word) || word < 0 || word > WORD_MAX) {
    throw new RangeError('E_CONTROL_REF32_BITS: unsigned u32 required');
  }
  if (word === 0) return null;
  const low = word % SLOT_SCALE;
  const generation = Math.floor(word / SLOT_SCALE);
  if (low === 0 || generation === 0) {
    throw new RangeError('E_CONTROL_REF32_BITS: forbidden slot/generation zero');
  }
  return {slot_index: low - 1, generation};
}

// Host-only authority table. The numeric storage word never grants access.
// Each issued ticket is branded by this table's private WeakMap, and the
// live slot must still contain that exact ticket and generation.
export class ScopedControlRef32Table {
  #slots = [];
  #free = [];
  #tickets = new WeakMap();
  #retired = false;
  #capacity;
  #generation_limit;
  constructor(capacity, generation_limit = CONTROL_REF32_GENERATION_LIMIT) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > CONTROL_REF32_SLOT_LIMIT ||
        !Number.isSafeInteger(generation_limit) || generation_limit < 1 ||
        generation_limit > CONTROL_REF32_GENERATION_LIMIT) throw new RangeError('E_CONTROL_REF32_CONFIG');
    this.#capacity = capacity;
    this.#generation_limit = generation_limit;
  }
  // Read-only preflight for trusted single-agent callers that must reserve
  // allocation capacity before constructing an expensive backing value.
  require_issue_capacity() {
    if (this.#retired) throw new RangeError('E_CONTROL_REF32_RETIRED');
    if (!this.#free.length && this.#slots.length >= this.#capacity)
      throw new RangeError('E_CONTROL_REF32_FULL');
  }
  issue(value) {
    this.require_issue_capacity();
    let index;
    if (this.#free.length) index = this.#free.pop();
    else {
      index = this.#slots.length;
      this.#slots.push({generation:1, ticket:null, value:undefined});
    }
    const slot = this.#slots[index];
    const ticket = Object.freeze({word:encode_control_ref32_v1(index, slot.generation)});
    this.#tickets.set(ticket, index);
    slot.value = value;
    slot.ticket = ticket;
    return ticket;
  }
  #validate(ticket) {
    if (this.#retired) throw new RangeError('E_CONTROL_REF32_RETIRED');
    const index = this.#tickets.get(ticket);
    if (index === undefined) throw new RangeError('E_CONTROL_REF32_AUTHORITY');
    const slot = this.#slots[index];
    if (slot.ticket !== ticket) throw new RangeError('E_CONTROL_REF32_AUTHORITY');
    return index;
  }
  resolve(ticket) { return this.#slots[this.#validate(ticket)].value; }
  release(ticket) {
    const index = this.#validate(ticket);
    const slot = this.#slots[index];
    this.#tickets.delete(ticket);
    slot.ticket = null;
    slot.value = undefined;
    if (slot.generation < this.#generation_limit) {
      slot.generation++;
      this.#free.push(index);
    }
  }
  retire() {
    this.#retired = true;
    this.#slots = [];
    this.#free = [];
    this.#tickets = new WeakMap();
  }
}
