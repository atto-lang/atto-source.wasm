# Amortized cooperation reference contract

The host-side reference uses 128 completed backedges per slow poll and a
512-backedge fairness threshold. Fairness resets are separate from hard
Wasmtime fuel. Counter saturation never disables the polling cadence. The task-owned 128-edge phase survives every dispatch reset; only the per-dispatch fairness count is reset. The Rust helper still aggregates the wide counter only on polls, using the remaining phase at the last dispatch/poll as the segment origin. The exhaustive partition test uses the same phase semantics as Java and LLVM; this does not establish guest lowering or configurable watchdog/time-debt parity.

This module is compiled for tests only. It is not a guest compiler pass,
scheduler implementation, or evidence that arbitrary guest loops yield.
The actual native runner retains the existing tenant_fuel lifetime ledger
and mandatory Wasmtime fuel. Production AOT remains disabled.

Required next gate: compiler-owned checkpoint instrumentation, ownership-safe
continuations, actual guest execution and cross-backend trace equivalence.
