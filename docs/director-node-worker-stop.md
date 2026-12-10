# Node Worker STOP receipt adapter (opt-in)

The `NodeWorkerStopHost` adapter is a **Node.js-only trusted host** integration of
`SupervisorStopLedger`. It is not a Wasm guest API. Its source is in
`src/node-worker-stop-lifecycle.mjs` and it must be given a separately
authenticated, import-free WebAssembly terminal-drain reducer.

## Trust and resource scope

- Each registered worker is a live `node:worker_threads.Worker` instance,
  exclusively owned for the lifetime of that worker, including across hosts.
- The adapter awaits a trusted `cancel_pending` callback. That callback must
  drain all relevant cancellation requests; the adapter cannot independently
  infer that arbitrary user work is drained.
- The adapter then awaits the **actual Node Worker.terminate() exit promise**
  and checks that the worker's `threadId` is -1.
- Registered host resources are closed via `close_async()` and independently
  checked via `verify_closed()`. These descriptors must be host-created and
  cannot be guest assertions.
- The issued receipt is an opaque local object bound to this host and actor
  incarnation and is consumed once by the ledger's verifier. A guest cannot
  fabricate it by sending an actor ID or a serializable receipt.
- After receipt confirmation, a separate single-flight STOP ticket must still
  be invoked, marked applied, and acknowledged (or independently reconciled)
  before capacity is refunded.
- Cancellation, termination or cleanup failures quarantine the actor and retain
  its charged capacity. There is **no automatic quarantine refund**.

## Proof boundaries

Successful execution proves Node Worker exit and the completion of the explicitly
registered resource checks only. It is **not** a general physical memory/allocator
reclamation guarantee, OS-wide leak audit, browser Worker termination proof,
cryptographic attestation, or complete concurrent scheduler verification.

The integration does not make an arbitrary `WebAssembly.Instance` trustworthy;
the embedding runtime must authenticate the reducer's exact bytes before
construction. All methods are trusted-host operations, not guest CONTROL calls.
