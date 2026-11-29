# Braced return-first scalar WASM delegation

The native LLVM compiler merged in atto-source.llvm #1155 is pinned at commit
2d17cf9f03b869837da6fbedb250f78a836c754b, root tree 5e0e959a826bfb01235238d30de744dde9d387c7.
This test intentionally does not change the legacy begin/end fixture or claim that it passes.

15 source headers (five prefixes times three introducers) must reach the real
LLVM wasm32 backend and existing atomic-release bridge; each isolated guest must
return 42 without host imports. Nine malformed headers must be rejected by the
native frontend itself and publish no artifact. The compiler binary is SHA-256
pinned at execution; the CI job must authenticate both full source trees before
building the compiler. No private checkout or JS source transformation.

Use the same mandatory environment as RETURN_FIRST_BEGIN_PARITY.md and run
node --test tests/return-prefix-braced-wasm32-parity.test.mjs.
