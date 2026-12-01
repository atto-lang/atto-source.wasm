# Lifecycle browser compiler artifact check

Provide a locally available, independently approved compiler Wasm and exact lifecycle source from runtime.atto #3 (blob b2e900250142f1d2b0a05d503427c1da5e1d5aec). Run from this repository:

```sh
timeout 60s node scripts/verify-vrtl-lifecycle-wasm.mjs /private/compiler.wasm /private/lifecycle.atto APPROVED_SHA256 b2e900250142f1d2b0a05d503427c1da5e1d5aec
```

Replace APPROVED_SHA256 with the independently reviewed artifact digest. Supply neither credentials nor public URLs. This is an artifact-driven check of the Rust browser compiler, not a second source compiler. It requires zero compiler imports, ABI 2, exact source, deterministic guest bytes, the 13-case fixture and 36-case matrix with result 42 and panic=0. Guest effects are denied. The script is a local trusted-tool qualification harness, not a sandbox; use the external process timeout. A matching digest alone is not release authorization. The checked-in CI tests only the artifact rejection path and syntax, so it must never be counted as actual guest parity. No compiler bytes are included, downloaded or published.
