# SQLite capability mutation port v1 (Node host)

Byte-identical host and test from public atto-source.js #912 08461d458e029536b8c8c9974396862b9c310c67. Narrow fixed-capability import, actual Wasm fixture hand-encoded rather than compiler-generated, strict bounds and independent persistent Node SQLite store. No browser provider, guest lowering, actual actor dispatch, network, or default import registration. Host authorization is mandatory. Same-cursor and sync protocols are not implemented here. Retention budget is permanent until a safe compaction design is implemented; separate storage format from atto-db.

Updated shared provider to JS fc542dea1b94615abe11f3b8863aa24856cf073b: WAL/FULL readback before claim; deny volatile path, shared memory and oversized fields.
