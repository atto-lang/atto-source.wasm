#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc=${CLANG:-clang}
flags=(-std=c11 -Wall -Wextra -Werror)
wasm=(--target=wasm32 -nostdlib -Wl,--no-entry -Wl,--export-all)
for opt in 0 2; do
    "$cc" "${flags[@]}" -O"$opt" q31-combine-reference.c -o "$work/ref"
    node test-q31-combine.mjs native "$work/ref"
    "$cc" "${flags[@]}" "${wasm[@]}" -O"$opt" q31-combine-reference.c -o "$work/ref.wasm"
    node test-q31-combine.mjs wasm "$work/ref.wasm"
done
"$cc" "${flags[@]}" -O1 -fsanitize=address,undefined -fno-sanitize-recover=all q31-combine-reference.c -o "$work/san"
node test-q31-combine.mjs native "$work/san"
"$cc" "${flags[@]}" -O2 -DMUTANT_NO_CARRY q31-combine-reference.c -o "$work/mutant"
"$cc" "${flags[@]}" "${wasm[@]}" -O2 -DMUTANT_NO_CARRY q31-combine-reference.c -o "$work/mutant.wasm"
for mode in native wasm; do
    file="$work/mutant"; [[ $mode == native ]] || file="$work/mutant.wasm"
    if node test-q31-combine.mjs "$mode" "$file" > "$work/mutant.log" 2>&1; then exit 1; fi
    grep -q 'AssertionError.*row 2' "$work/mutant.log"
    echo "missing carry rejected: $mode row 2"
done
