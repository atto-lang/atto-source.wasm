# SQLite capability mutation port v1 (Node host)

Byte-identical host and test from public atto-source.js #912 08461d458e029536b8c8c9974396862b9c310c67. Narrow fixed-capability import, actual Wasm fixture hand-encoded rather than compiler-generated, strict bounds and independent persistent Node SQLite store. No browser provider, guest lowering, actual actor dispatch, network, or default import registration. Host authorization is mandatory. Same-cursor and sync protocols are not implemented here. Retention budget is permanent until a safe compaction design is implemented; separate storage format from atto-db.

Updated shared provider to JS fc542dea1b94615abe11f3b8863aa24856cf073b: WAL/FULL readback before claim; deny volatile path, shared memory and oversized fields.

Shared direct native C / Node mutation differential from JS 1ce05a1dbed48def597793ff1fb0ad6611d1a3f0; scopes comparison to pre-ACK mutations, not full storage schema or guest parity.

Shared dispatcher admission profile from JS e12b2860f57c5cab943afe8d722a85411f140eee: grant and module/link admission precede DB claim; reject start, bound module bytes and private imported memory, revoke import before closing. Narrow fixture ABI, not compiler lowering, signature validation or full sandbox.

Typed Wasm trampoline enforces exact function signature at engine link before opening SQLite, including incompatible i64 revision and return types. General sandbox and compiler lowering remain pending.

## Source-compiled interoperability

An explicit workflow consumes public Rust #1630 at 6f3bed07f980fc7a85e44dad3f9db0d237a7f3de and executes its actual source-generated SQLite WASM fixtures against this repository's host port. The pinned restricted emitter supports immutable constants and a signed i64 revision runtime parameter. Host blobs are unchanged and identical to the previously tested Node provider. This is producer/consumer interoperability, not the WASM repository's own compiler lowering. Full pinned attoc build and new workflow execution remain separate qualification requirements.
