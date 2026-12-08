#!/usr/bin/env bash
# Public compiler only. This is a source-pinned diagnostic build, not a signed release.
set -euo pipefail
export GIT_TERMINAL_PROMPT=0
commit=05a09fc1f66b26ce890e14dd85369ed4e289c989
tree=ac9083bd212aa2e000d0715c4dab6b80a5f4b22b
test -n "$RUNNER_TEMP"
test -n "$GITHUB_ENV"
test "$(git hash-object --no-filters contracts/attoxp-delivery-v1/admission.atto)" = bc8464391d7019722a81f5de32646a8b40d7e7b9
root="$(mktemp -d "$RUNNER_TEMP/attoxp-llvm.XXXXXXXX")"
git init -q "$root/source"
git -C "$root/source" -c credential.helper= fetch --no-tags --depth=1 https://github.com/atto-lang/atto-source.llvm.git "$commit"
git -C "$root/source" -c core.hooksPath=/dev/null checkout --detach FETCH_HEAD
verify_source() {
  test "$(git -C "$root/source" rev-parse HEAD)" = "$commit"
  test "$(git -C "$root/source" rev-parse 'HEAD^{tree}')" = "$tree"
  test -z "$(git -C "$root/source" status --porcelain --untracked-files=all)"
  test -z "$(git -C "$root/source" ls-files --others --ignored --exclude-standard)"
}
verify_source
git -C "$root/source" log -1 --format='ATTOXP_LLVM_HEAD_TREE %H %T'
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends clang llvm-dev lld cmake ninja-build
cmake -G Ninja -S "$root/source" -B "$root/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON -DLLVM_DIR="$(llvm-config --cmakedir)"
cmake --build "$root/build" --target oreslang-llvmc --parallel 2
verify_source
binary="$root/build/oreslang-llvmc"
test -f "$binary" && test ! -L "$binary" && test -x "$binary"
digest="$(sha256sum "$binary" | cut -d' ' -f1)"
[[ "$digest" =~ ^[a-f0-9]{64}$ ]]
printf 'ATTOXP_DELIVERY_COMPILER_SHA256=%s\n' "$digest"
printf 'ATTOXP_DELIVERY_LLVM_COMPILER=%s\nATTOXP_DELIVERY_LLVM_COMPILER_SHA256=%s\n' "$binary" "$digest" >> "$GITHUB_ENV"
