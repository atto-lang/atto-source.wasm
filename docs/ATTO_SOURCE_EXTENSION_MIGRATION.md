# Canonical Atto source examples
Ten scalar examples have canonical .atto spellings byte-identical to the
retained .ores fixtures. The native source-to-AOT verifier uses .atto for
the six general scalar fixtures and retains the separately digest-pinned
flags2env legacy fixture. This does not change the source language or
certify arbitrary programs. The real LLVM compiler, Wasm linker and
development-only native precompiler/runner must actually execute the gate.
