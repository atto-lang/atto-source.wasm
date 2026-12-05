# Draft: Measure portable guest host loading and execution

Use identical authenticated compiler-generated Wasm guest bytes on supported hosts. Measure host process startup, module validation/instantiation, worker startup, first actor message and steady-state throughput separately; pin host/version, Wasm feature set and ABI. Track JS heap, linear memory and process RSS distinctly. Compare Node and browser profiles only where equivalent, and do not claim Bun/Deno support absent receipts. Reuse #229 bounded ACK/IO work rather than alter actor semantics. Negative cases: incompatible imports, denied capability, malformed module, worker cancellation. No host simulation as guest proof.

## Dependencies and gates
See [benchmark protocol](https://github.com/atto-lang/atto-benchmarks/pull/16), [syntax agreement](https://github.com/atto-lang/atto-spec/pull/522) and [evidence admission](https://github.com/atto-lang/atto-platform-conformance/pull/1264). Reconcile existing Atto and legacy work before coding. Exact-head execution required; this is a draft design, not tested support.
