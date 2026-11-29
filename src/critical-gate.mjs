/**
 * Host-side logical ticket admission for future Wasm critical {} integration.
 * This is NOT a guest-visible Wasm ABI or a replacement for the real compiler.
 * No guest continuation or callback runs during admission, handoff or retire.
 *
 * The JS host event loop serializes bookkeeping, but execution requires a
 * separate trusted scheduler with actor-generation and tenant authorization.
 */
const NativeWeakMap=WeakMap, apply=Reflect.apply, get=WeakMap.prototype.get, put=WeakMap.prototype.set;
const freeze=Object.freeze, create=Object.create, safeMax=Number.MAX_SAFE_INTEGER;
const push=Array.prototype.push, shift=Array.prototype.shift, splice=Array.prototype.splice, indexOf=Array.prototype.indexOf;
const tickets = new NativeWeakMap();
const MAX_WAITERS = 8192;

export class CriticalGate {
  static MAX_WAITERS = MAX_WAITERS;
  #owner = null;
  #waiting = [];
  #issued = 0;
  #retired = false;

  #ticket() {
    if (this.#issued >= safeMax)
      throw Error("critical ticket sequence exhausted");
    this.#issued++;
    const token = freeze(create(null));
    apply(put,tickets,[token,{gate:this,sequence:this.#issued}]);
    return token;
  }

  // Synchronous attempt: no Promise, no queue, no waiting on a guest body.
  tryRequest() {
    if (this.#retired || this.#owner !== null || this.#waiting.length !== 0)
      return null;
    this.#owner = this.#ticket();
    return this.#owner;
  }

  request() {
    if (this.#retired) throw Error("critical gate retired");
    const immediate = this.#owner === null && this.#waiting.length === 0;
    if (!immediate && this.#waiting.length >= MAX_WAITERS)
      throw Error("critical waiter limit exceeded");
    const token = this.#ticket();
    if (immediate) {
      this.#owner = token;
      return freeze({ticket: token, admission: "ACQUIRED"});
    }
    apply(push,this.#waiting,[token]);
    return freeze({ticket: token, admission: "QUEUED"});
  }

  // The caller must schedule a returned token only after generation checks.
  release(token) {
    const identity = token != null && (typeof token === "object" ||
      typeof token === "function") ? apply(get,tickets,[token]) : undefined;
    if (!identity || identity.gate !== this || identity.sequence > this.#issued)
      throw Error("foreign or invalid critical ticket");
    if (this.#retired) return null;
    if (this.#owner === token) {
      this.#owner = apply(shift,this.#waiting,[]) ?? null;
      return this.#owner;
    }
    const at = apply(indexOf,this.#waiting,[token]);
    if (at !== -1) apply(splice,this.#waiting,[at,1]);
    return null;
  }

  holds(token) {
    return !this.#retired && this.#owner === token &&
      tickets.get(token)?.gate === this;
  }

  get waiting() { return this.#waiting.length; }
  get retired() { return this.#retired; }

  // Only after the physical guest body is quiescent: this is not rollback.
  retire() {
    this.#retired = true;
    this.#owner = null;
    this.#waiting.length = 0;
  }
}
