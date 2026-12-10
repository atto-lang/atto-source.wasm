#!/usr/bin/env bash
# Build the reviewed public compiler for the required AttoXP guest test.
# The source commit and tree must both match before any build takes place.
set -euo pipefail
if (( $# == 0 )); then
  echo 'usage: with-attoxp-llvm-compiler.sh COMMAND [ARG...]' >&2
  exit 2
fi
readonly commit=05a09fc1f66b26ce890e14dd85369ed4e289c989
readonly tree=ac9083bd212aa2e000d0715c4dab6b80a5f4b22b
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/attoxp-llvm.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export GIT_TERMINAL_PROMPT=0
git init -q "$work/source"
git -C "$work/source" -c credential.helper= fetch --no-tags --depth=1 https://github.com/atto-lang/atto-source.llvm.git "$commit"
git -C "$work/source" checkout --detach FETCH_HEAD
test "$(git -C "$work/source" rev-parse HEAD)" = "$commit"
test "$(git -C "$work/source" rev-parse 'HEAD^{tree}')" = "$tree"
git -C "$work/source" diff --quiet HEAD --
test -z "$(git -C "$work/source" ls-files --others --exclude-standard)"
printf 'ATTOXP_LLVM_SOURCE_COMMIT=%s\nATTOXP_LLVM_SOURCE_TREE=%s\n' "$commit" "$tree"
cmake -G Ninja -S "$work/source" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON -DLLVM_DIR="$(llvm-config --cmakedir)"
cmake --build "$work/build" --target oreslang-llvmc --parallel 2
export ORESLANG_LLVM_COMPILER="$work/build/oreslang-llvmc"
test -f "$ORESLANG_LLVM_COMPILER"
test -x "$ORESLANG_LLVM_COMPILER"
ORESLANG_LLVM_COMPILER_SHA256=$(sha256sum "$ORESLANG_LLVM_COMPILER" | cut -d' ' -f1)
export ORESLANG_LLVM_COMPILER_SHA256
[[ "$ORESLANG_LLVM_COMPILER_SHA256" =~ ^[0-9a-f]{64}$ ]]
printf 'ATTOXP_LLVM_COMPILER_SHA256=%s\n' "$ORESLANG_LLVM_COMPILER_SHA256"
"$@"
