#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fetch_pin() {
  local repo="$1" sha="$2" tree="$3" dst="$4"
  git init -q "$dst"
  git -C "$dst" -c credential.helper= -c http.extraHeader= fetch --no-tags --depth=1 "https://github.com/atto-lang/$repo.git" "$sha"
  git -C "$dst" checkout --detach FETCH_HEAD
  test "$(git -C "$dst" rev-parse HEAD)" = "$sha"
  test "$(git -C "$dst" write-tree)" = "$tree"
  test -z "$(git -C "$dst" status --porcelain)"
}
export ATTO_BROWSER_SOURCE_SHA=ef705cf191245387647b7f49bb37e3b4ec4ee632
export ATTO_BROWSER_SOURCE_TREE=d5c0e130d28d564a428893248481c890acb2bb8e
export ATTO_CONDITIONAL_SPEC_SHA=903378347baffbd0e259d9b50b9906607699b707
export ATTO_CONDITIONAL_SPEC_TREE=68a9882ef8c7cc6ec034999b2719fd47ad6036ac
fetch_pin atto-source.rs "$ATTO_BROWSER_SOURCE_SHA" "$ATTO_BROWSER_SOURCE_TREE" "$tmp/rust"
fetch_pin atto-spec "$ATTO_CONDITIONAL_SPEC_SHA" "$ATTO_CONDITIONAL_SPEC_TREE" "$tmp/spec"
rustup toolchain install 1.85.1 --profile minimal
rustup target add wasm32-unknown-unknown --toolchain 1.85.1
(cd "$tmp/rust" && cargo +1.85.1 build --locked --lib --release --target wasm32-unknown-unknown)
export ATTO_BROWSER_COMPILER="$tmp/rust/target/wasm32-unknown-unknown/release/atto_compiler.wasm"
export ATTO_CONDITIONAL_CORPUS="$tmp/spec/conformance/conditional-return-boundaries-v1.json"
export ATTO_BROWSER_COMPILER_SHA256="$(sha256sum "$ATTO_BROWSER_COMPILER" | cut -d' ' -f1)"
export ATTO_CONDITIONAL_CORPUS_SHA256="$(sha256sum "$ATTO_CONDITIONAL_CORPUS" | cut -d' ' -f1)"
export ATTO_CONDITIONAL_BROWSER_REQUIRED=1
node --version
node --test "$root/tests/fixtures/conditional-return-selector-corpus.test.mjs" "$root/tests/conditional-return-browser-abi.test.mjs"
