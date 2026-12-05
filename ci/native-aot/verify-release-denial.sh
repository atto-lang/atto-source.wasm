#!/usr/bin/env bash
# Use a genuinely compiled local fixture, not caller-provided arbitrary native bytes.
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$PWD"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export CARGO_INCREMENTAL=0
export CARGO_BUILD_JOBS=2
cargo +1.96.0 build --locked --manifest-path aot-host/precompile/Cargo.toml --bin oreslang-aot-build --target-dir "$tmp/builder-target"
builder="$tmp/builder-target/debug/oreslang-aot-build"
printf 'target triple = "wasm32-unknown-unknown"\ndefine i64 @main() { ret i64 42 }\n' |
  clang --target=wasm32 -x ir -Oz -nostdlib -Wl,--no-entry -Wl,--export=main -Wl,--initial-memory=131072 -Wl,--max-memory=131072 -o "$tmp/fixture.wasm" -
source_pin=$(sha256sum "$tmp/fixture.wasm" | cut -d ' ' -f 1)
"$builder" "$tmp/fixture.wasm" "$source_pin" "$tmp/fixture.cwasm" > "$tmp/meta"
pin=$(sed -n 's/^aot_sha256=//p' "$tmp/meta")
[[ "$pin" =~ ^[0-9a-f]{64}$ ]]
test "$pin" = "$(sha256sum "$tmp/fixture.cwasm" | cut -d ' ' -f 1)"
echo "AOT_DENIAL_FIXTURE source=$source_pin artifact=$pin"
manifest=aot-host/run/Cargo.toml
target="$tmp/runner-target"
denied() {
  local binary="$1" name="$2" rc
  set +e
  timeout 30s "$binary" "$tmp/fixture.cwasm" "$pin" > "$tmp/$name.out" 2> "$tmp/$name.err"
  rc=$?
  set -e
  test "$rc" = 1
  test ! -s "$tmp/$name.out"
  test "$(grep -Fc 'AOT execution is disabled unless' "$tmp/$name.err")" = 1
  echo "AOT_DENIAL_PASS $name"
}
cargo +1.96.0 build --locked --manifest-path "$manifest" --target-dir "$target"
denied "$target/debug/oreslang-aot-run" default_debug
cargo +1.96.0 build --locked --manifest-path "$manifest" --target-dir "$target" --features insecure-dev-caller-pin
test "$(timeout 30s "$target/debug/oreslang-aot-run" "$tmp/fixture.cwasm" "$pin")" = 42
echo 'AOT_DEV_POSITIVE_PASS result=42'
cargo +1.96.0 build --release --locked --manifest-path "$manifest" --target-dir "$target"
denied "$target/release/oreslang-aot-run" ordinary_release
cargo +1.96.0 build --release --locked --manifest-path "$manifest" --target-dir "$target" --features insecure-dev-caller-pin --config profile.release.debug-assertions=true
denied "$target/release/oreslang-aot-run" forced_release_assertions_and_feature
cargo +1.96.0 tree --locked --manifest-path "$manifest" --features insecure-dev-caller-pin > "$tmp/runtime-tree"
if grep -E 'wasmtime(-internal)?-(cranelift|winch)' "$tmp/runtime-tree"; then exit 1; fi
echo 'AOT_RELEASE_DENIAL_MATRIX_PASS'
