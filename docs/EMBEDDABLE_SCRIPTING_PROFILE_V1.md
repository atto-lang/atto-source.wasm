# Embeddable scripting profile v1

Status: **draft, first executable slice** (Wasm host library).
Feature 14 of the 15 proposals.

## Goal

Let applications (games, editors, databases, proxies, the ores platform
itself) embed AttoLang as a **controlled extension language**, like Lua or
Starlark, where the embedder decides exactly what a script may touch, how
much memory it gets and how long it may run. The guarantees must be
deterministic, not timing-based.

## Shipped: `src/scripting-profile-v1.mjs`

`prepareScript(bytes, {grants, maxMemoryPages})` is pure and never
instantiates. `createScriptHost(...).load(bytes)` then `script.call(name, args, {fuel})`.

| Guarantee | Mechanism | Diagnostic |
| --- | --- | --- |
| Capabilities | Imports only from `atto_host`, only names the embedder granted, exact all-i64 signature. No WASI or imported memory/table/global. | `E_SCRIPT_CAPABILITY` |
| No hidden execution | Start section rejected; the embedder decides when code runs. | `E_SCRIPT_UNSUPPORTED` |
| Memory bound | One memory, must declare a max ≤ limit, unshared, 32-bit. | `E_SCRIPT_MEMORY` |
| **Deterministic fuel** | Bytecode rewrite: every function entry and loop header decrements a private i64 global and traps below zero. Infinite loops and unbounded recursion stop at the same instruction on every machine. | `E_SCRIPT_FUEL` |
| Known instructions only | MVP plus sign-ext, sat-trunc, bulk memory and ref types. SIMD, atomics, exceptions and tail calls are rejected, so the rewriter never mis-skips an opcode. | `E_SCRIPT_UNSUPPORTED_OPCODE` |
| Contained failures | Traps, stack exhaustion and bad host returns are mapped to typed errors; the instance stays usable after a fuel trap. | `E_SCRIPT_TRAP` / `E_SCRIPT_STACK` / `E_SCRIPT_HOST` |
| No re-entrancy | A capability cannot call back into the running script. | `E_SCRIPT_REENTRY` |

The fuel cost model is one unit per function entry plus one per loop
iteration, so `sum(10)` costs exactly 11 (tested). The rewrite is validated
with `WebAssembly.validate` before use. The `__atto_fuel` export name is
reserved.

## Tests: `tests/scripting-profile-v1.test.mjs` (7 cases)
Real Wasm modules assembled in the test: correct results with exact and
repeatable fuel, an infinite loop and unbounded recursion both stopped by
fuel, stack exhaustion with huge fuel, granted capabilities with a host
i64-range check, the capability manifest matrix (ungranted, mistyped, WASI,
imported memory), memory, start, SIMD and tail-call rejection, malformed
input, trap containment, export filtering, and module preservation.

## Relation to existing admission
`guest-admission.mjs` admits **zero-capability** scalar guests and isolates
them in a Worker. This profile is the next step: an explicit, typed
capability set plus deterministic fuel. Running a prepared script inside
the existing isolated Worker (for wall-clock and memory-space isolation as
well) is the next slice.

## Proposed AttoLang/embedder surface

```atto
// script side: capabilities appear as an imported host module
import host fnc get(int key): int from "atto_host";
pub fnc on_event(int key): int { return get(key) + 1; }
```

```js
const host = createScriptHost({ grants: { get: { params: ['i64'], results: ['i64'], fn: lookup } }, maxMemoryPages: 4 });
const script = await host.load(compiledBytes);
script.call('on_event', [7n], { fuel: 10_000n });
```

## Next slices
1. Run prepared scripts in the existing isolated Worker runner.
2. Capability types beyond i64 (bytes through a host-owned arena).
3. The same profile on the native backends (Cranelift/LLVM) with an
   identical fuel model, so script costs are portable.
4. A per-capability fuel price set by the embedder.

### Fuel authority hardening

Each admitted host invocation must use a bigint in the nonnegative signed i64 range (0 through 2^63 - 1); oversized values are rejected rather than silently wrapped by the Wasm global assignment. The original module must validate before rewritten bytes are published, so previously invalid global indices cannot acquire access to the injected metering global. Code-body lengths are bounded by their original section. Invalid memory-limit configuration fails closed. Fuel is **per invocation**, not a lifetime actor quota; host capability duration, dynamic instruction costs (including bulk operations), OS isolation, and cross-invocation lifetime accounting require separate controls. No parity or production-isolation claim follows from this opt-in profile alone.

### Optional instance lifetime fuel

`createScriptHost({ lifetimeFuel: 100n })` gives each loaded instance an independent allowance of 100 metered function entries/loop headers, bounded to 1–100,000,000. Null preserves the per-call profile. Each call receives min(requested, remaining); the finally path debits consumed units on success and on exceptions, treating -1 as a denied-charge sentinel. Exhaustion permanently rejects calls with E_SCRIPT_LIFETIME_FUEL. Loading a new instance remains trusted host authority, not an actor-wide or host-wide quota. No fixed recursion-depth, weighted instruction, or isolation proof is claimed.

### Optional call-depth bound

`maxCallDepth` is null (legacy behavior) or an integer 1–256. The exported root occupies one slot. Stack-neutral instrumentation reserves a slot before each direct or indirect call, including host calls, and returns it after successful completion. Branches and early returns in a callee do not skip its caller's release. Guest exception handling and tail calls remain rejected. A denied nested call traps before entering the callee (`E_SCRIPT_DEPTH`); invocation unwind resets depth only, not lifetime fuel. Engine-native stack exhaustion can occur earlier for large frames; this is a logical nesting bound, not a byte-level stack or wall-clock guarantee. Trusted host code and cross-instance calls are outside this instance-local bound.
