#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc=${CLANG:-clang}
flags=(-std=c11 -Wall -Wextra -Werror)
exports=()
for symbol in bound_begin bound_put bound_seal bound_add bound_finish bound_loaded bound_sealed get_epoch get_limit get_count get_high get_low covered; do exports+=("-Wl,--export=$symbol"); done
native() {
    "$cc" "${flags[@]}" "$@" -Dmain=coverage_reference_cli -c q31-coverage-reference.c -o "$work/coverage.o"
    "$cc" "${flags[@]}" "$@" q31-input-bound-reference.c "$work/coverage.o" -o "$work/native"
}
wasm() {
    "$cc" "${flags[@]}" --target=wasm32 -ffreestanding -nostdlib -Wl,--no-entry "${exports[@]}" "$@" q31-coverage-reference.c q31-input-bound-reference.c -o "$work/ref.wasm"
}
for opt in 0 2; do
    native -O"$opt"; node test-q31-input-bound.mjs native "$work/native"
    wasm -O"$opt"; node test-q31-input-bound.mjs wasm "$work/ref.wasm"
done
native -O1 -fsanitize=address,undefined -fno-sanitize-recover=all
node test-q31-input-bound.mjs native "$work/native"
native -O2 -DMUTANT_UNBOUND_RESULT
wasm -O2 -DMUTANT_UNBOUND_RESULT
for mode in native wasm; do
    file="$work/native"; [[ $mode == native ]] || file="$work/ref.wasm"
    if node test-q31-input-bound.mjs "$mode" "$file" > "$work/mutant.log" 2>&1; then exit 1; fi
    grep -q 'AssertionError.*row 4' "$work/mutant.log"
    echo "unbound-result mutant rejected: $mode row 4"
done
