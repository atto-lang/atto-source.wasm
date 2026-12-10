#!/usr/bin/env bash
# Build the exact public compiler already required by the delivery admission gate.
# Do not accept ambient binaries, credentials or unpinned sources.
set -euo pipefail
if (( $# == 0 )); then
  echo 'usage: run-ci-with-delivery-compiler.sh command [args...]' >&2
  exit 2
fi
: "${RUNNER_TEMP:?runner temp directory required}"
work=$(mktemp -d "$RUNNER_TEMP/attoxp-llvm.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export GIT_TERMINAL_PROMPT=0
git init "$work/source"
git -C "$work/source" -c credential.helper= fetch --no-tags --depth=1 https://github.com/atto-lang/atto-source.llvm.git 05a09fc1f66b26ce890e14dd85369ed4e289c989
git -C "$work/source" checkout --detach FETCH_HEAD
test "$(git -C "$work/source" rev-parse HEAD)" = 05a09fc1f66b26ce890e14dd85369ed4e289c989
test "$(git -C "$work/source" rev-parse 'HEAD^{tree}')" = ac9083bd212aa2e000d0715c4dab6b80a5f4b22b
export ORESLANG_LLVM_SOURCE_SHA="$(git -C "$work/source" rev-parse HEAD)"
export ORESLANG_LLVM_SOURCE_TREE="$(git -C "$work/source" rev-parse 'HEAD^{tree}')"
printf 'ATTOXP_LLVM_SOURCE_HEAD_TREE=%s %s\n' "$ORESLANG_LLVM_SOURCE_SHA" "$ORESLANG_LLVM_SOURCE_TREE"
cmake -G Ninja -S "$work/source" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON -DLLVM_DIR="$(llvm-config --cmakedir)"
cmake --build "$work/build" --target oreslang-llvmc --parallel 2
export ORESLANG_LLVM_COMPILER="$work/build/oreslang-llvmc"
test -x "$ORESLANG_LLVM_COMPILER"
export ORESLANG_LLVM_COMPILER_SHA256="$(sha256sum "$ORESLANG_LLVM_COMPILER" | cut -d' ' -f1)"
[[ "$ORESLANG_LLVM_COMPILER_SHA256" =~ ^[0-9a-f]{64}$ ]]
printf 'ATTOXP_COMPILER_SHA256=%s\n' "$ORESLANG_LLVM_COMPILER_SHA256"
"$@"
