# Wasm host reactor credit experiment (draft)

This repository is the Wasm execution host, not a separate source compiler. Complement [socket worker retirement #607](https://github.com/atto-lang/atto-source.wasm/pull/607), [continuation proof #645](https://github.com/atto-lang/atto-source.wasm/pull/645) and legacy [reactor capability #186](https://github.com/ores-truffle-oreslang/oreslang-source.wasm/pull/186).

Use bounded per-worker outstanding operation and byte credits; issue host completion tickets carrying guest incarnation and operation generation. Ownership transfer of compatible ArrayBuffer backing stores is optional and must not detach a still-borrowed region; copy or reject otherwise. JS host GC is distinct from guest linear memory. Browser host capabilities differ from Node; no raw TCP in browsers, no unverified claims for Bun/Deno. Preserve current capability mediation and no shadow interpreter.

Acceptance: generated guest on Node and browser supported host profiles; stalled worker cannot cause unbounded host queues; duplicate/stale completion never resumes retired guest; transfer/reject preserves ownership; unrelated worker progress while one operation waits; measure copied bytes, peak guest and host memory separately, p99. Use existing runtime as canonical; proposal only.
