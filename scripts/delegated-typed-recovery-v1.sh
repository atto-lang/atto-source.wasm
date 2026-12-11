#!/usr/bin/env bash
# Actual Rust-generated guest Wasm. This is a delegated consumer lane, not
# the browser-v2 entry ABI, an independent compiler, or a vendor refresh.
set -euo pipefail
rust=$(realpath "$1")
fixture=$(realpath "$2")
build=$(realpath -m "$3")
test "$(git -C "$rust" rev-parse HEAD)" = bd25f3d4123e37989fd14cdd08a46954299b3489
test "$(git -C "$rust" rev-parse HEAD^{tree})" = 59a5c68a00099c402661ae5177d3adbf0fb16d6b
test "$(git -C "$rust" hash-object "$rust/src/typed_overflow_wasm_v1.rs")" = 0c7d78e5bbef4340795d626cbe2d08105d5c58a0
test "$(git -C "$rust" hash-object "$rust/tests/typed_overflow_wasm_v1.sh")" = 2133d84c5233dda4698f5681bb5008e8ff6d956a
test "$(git -C "$fixture" rev-parse HEAD)" = 9b092f4281961405e9e1a872f73b35101ca471c8
test "$(git -C "$fixture" rev-parse HEAD^{tree})" = 8aa11452d3605f98fa9153cb20237f71034b8357
git -C "$rust" fsck --full
git -C "$fixture" fsck --full
test -z "$(git -C "$rust" status --porcelain --untracked-files=all)"
test -z "$(git -C "$fixture" status --porcelain --untracked-files=all)"
test ! -e "$build"
cargo build --manifest-path "$rust/Cargo.toml" --locked --release --bin attoc --target-dir "$build"
test -x "$build/release/attoc"
sha256sum "$build/release/attoc"
log=$(mktemp)
trap 'rm -f -- "$log"' EXIT
bash "$rust/tests/typed_overflow_wasm_v1.sh" "$build/release/attoc" "$fixture/fixtures/nested-typed-recovery" | tee "$log"
grep -Fx 'RUST_NESTED_RECOVERY_PASS dynamic=85683 closed=30 extra=92 invalid=11' "$log"
test -z "$(git -C "$rust" status --porcelain --untracked-files=all)"
test -z "$(git -C "$fixture" status --porcelain --untracked-files=all)"
echo 'WASM_DELEGATED_RECOVERY_V1_PASS dynamic=85683 closed=30 extra=92 invalid=11'
