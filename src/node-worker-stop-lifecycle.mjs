/**
 * Node-only trusted host adapter for actual worker termination.
 *
 * This module is not exposed to Wasm guests. It witnesses Node Worker exit and
 * explicit, host-registered resource cleanup. It cannot prove reclamation of
 * unregistered OS/allocator resources. Callers must independently authenticate
 * the import-free terminal-drain Wasm instance before constructing this host.
 */
import {Worker} from 'node:worker_threads';
import {SupervisorStopLedger} from './supervisor-stop-ledger.mjs';

// No Worker object may represent two physical actors, even across host ledgers.
const ownedWorkers = new WeakSet();
const MAX_TRACKED_RESOURCES = 1024;

export class NodeWorkerStopHost {
  #ledger;
  #children = new WeakMap();
  #receipts = new WeakMap();
  #consumedReceipts = new WeakSet();

  constructor({supervisor, group, capacity = 1024, terminalDrainInstance}) {
    if (!(terminalDrainInstance instanceof WebAssembly.Instance))
      throw new TypeError('trusted terminal drain Wasm instance required');
    this.#ledger = new SupervisorStopLedger({
      supervisor, group, capacity, terminalDrainInstance,
      physicalReceiptVerifier: (identity, receipt) => this.#verify_receipt(identity, receipt)
    });
  }

  get ledger() { return this.#ledger; }

  #verify_receipt(identity, receipt) {
    if (receipt === null || typeof receipt !== 'object' ||
        this.#consumedReceipts.has(receipt)) return false;
    const record = this.#receipts.get(receipt);
    if (!record || !record.exited || !record.released ||
        record.actorId !== identity.actorId ||
        record.incarnation !== identity.incarnation) return false;
    // Consumption belongs to this host authority, not to any guest-supplied
    // receipt or another supervisor ledger with identical textual IDs.
    this.#consumedReceipts.add(receipt);
    return true;
  }

  register_worker({actorId, incarnation, worker, resources = []}) {
    if (!(worker instanceof Worker) || worker.threadId < 0 ||
        ownedWorkers.has(worker))
      throw new TypeError('live, exclusively owned Node Worker required');
    if (!Array.isArray(resources) || resources.length > MAX_TRACKED_RESOURCES ||
        new Set(resources).size !== resources.length)
      throw new TypeError('bounded, unique host resource descriptors required');
    // Verify upfront so a malformed resource descriptor cannot consume capacity.
    const tracked = resources.map(resource => {
      if (!resource || typeof resource !== 'object' ||
          typeof resource.close_async !== 'function' ||
          typeof resource.verify_closed !== 'function')
        throw new TypeError('resource requires close_async and verify_closed');
      return Object.freeze({
        close_async: resource.close_async.bind(resource),
        verify_closed: resource.verify_closed.bind(resource)
      });
    });
    const child = this.#ledger.register({actorId, incarnation});
    ownedWorkers.add(worker);
    this.#children.set(child, {
      actorId, incarnation, worker, tracked, phase: 'active'
    });
    return child;
  }

  /**
   * Cancellation/drain is a TRUSTED host callback. Awaiting it cannot by
   * itself prove all work drained; the host owns that implementation.
   *
   * On any failure capacity stays charged. Terminal failure states are not
   * recoverable here: a separate authenticated recovery protocol is required.
   */
  async drain_and_finalize(child, {cancel_pending} = {}) {
    const state = this.#children.get(child);
    if (!state || state.phase !== 'active')
      throw Error('foreign, stale or already claimed worker');
    if (typeof cancel_pending !== 'function')
      throw new TypeError('trusted cancel_pending callback required');
    // Claim synchronously before the first await to fence concurrent attempts.
    state.phase = 'draining';
    if (!this.#ledger.terminal_drain_event(child, 0))
      throw Error('terminal drain claim rejected');
    try {
      await cancel_pending();
    } catch (error) {
      this.#ledger.terminal_drain_event(child, 2);
      state.phase = 'quarantined';
      throw error;
    }
    if (!this.#ledger.terminal_drain_event(child, 1) ||
        !this.#ledger.terminal_drain_event(child, 3)) {
      state.phase = 'quarantined';
      throw Error('terminal drain progress rejected');
    }
    try {
      // Node's terminate() promise resolves after the worker has exited.
      const exitCode = await state.worker.terminate();
      if (!Number.isInteger(exitCode) || state.worker.threadId !== -1)
        throw Error('Node Worker exit not independently confirmed');
      for (const resource of state.tracked) {
        await resource.close_async();
        if (await resource.verify_closed() !== true)
          throw Error('registered resource release not confirmed');
      }
      const receipt = Object.freeze(Object.create(null));
      this.#receipts.set(receipt, Object.freeze({
        actorId: state.actorId, incarnation: state.incarnation,
        exited: true, released: true
      }));
      if (!this.#ledger.terminal_drain_event(child, 4))
        throw Error('terminal drain confirmation rejected');
      // Only this host can issue the receipt, and verifier consumes it once.
      this.#ledger.confirm_physical_reclamation(child, receipt);
      state.phase = 'finalized';
      return Object.freeze({phase: 'finalized', exitCode});
    } catch (error) {
      if (this.#ledger.terminal_drain_phase(child) === 3)
        this.#ledger.terminal_drain_event(child, 5);
      state.phase = 'quarantined';
      throw error;
    }
  }
}
