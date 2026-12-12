# Shared standard-library adoption

Portable implementations belong in [atto-common-source/stdlib](https://github.com/atto-lang/atto-common-source/tree/main/stdlib).
The [shared-source guide](https://github.com/atto-lang/atto-common-source/blob/8e8b77f53b81b9bf45cd339c8822b196af4a34c1/docs/SHARED_STDLIB.md) sets a 50% floor and approximately
80% target per applicable layer. Keep runtime bindings and target-specific
source in this repository. See the [fleet audit](https://github.com/atto-lang/atto-common-source/blob/8e8b77f53b81b9bf45cd339c8822b196af4a34c1/docs/STDLIB_OWNERSHIP_AUDIT.md) and
[rollout tracker](https://github.com/atto-lang/atto-common-source/issues/327).

## First adoption

1. The normal Wasm compiler artifact comes from `atto-source.rs`. Adopt that compiler’s verified `core/cmp` pin in the artifact build used here. Record both the compiler SHA and the packaged Wasm artifact digest. Count a unit here only if this repository actually ships its source under its own lock. Record upstream compiler adoption separately when this repository ships just the artifact.
2. Exercise the resulting Wasm guest with `tests/atto-library-core-guest.test.mjs` and the production Rust/Wasm corpus. Add an import-table check for the freestanding case and reject hosted imports in that profile. Keep browser and JavaScript host bindings, worker memory ownership and Wasm import admission local.
3. Keep the compiler’s normal build and packaging in the test path. Record
   the compiler commit and tree, source pin and assembled digest, target
   profile and executed positive and negative guest results.

## CI

The [ownership workflow](../.github/workflows/shared-stdlib-ownership.yml)
reports source share from the committed tree. Shared credit requires a source
lock verified against common-source Git history. An extension adds local
bytes and a full variant earns zero shared bytes. The workflow result is
source-provenance evidence. Guest and artifact results come from their
respective compiler workflows.

This first check reports the baseline. Require the lock with the first
production unit and apply the 50% floor after qualifying each layer.
