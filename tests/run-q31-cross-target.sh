#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $(git hash-object q31-cross-target.c) == cb720bcf954190edaba7d139690618eb6b777195 ]]
[[ $(git hash-object test-q31-cross.c) == 415f1636f20c3ffa090f680ed745c0a57b2eb2b4 ]]
[[ $(git hash-object test-q31-cross.mjs) == f1047a38cd1ef6d7981b0b277303b58f4fab7787 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc=${CLANG:-clang}
flags=(-std=c11 -Wall -Wextra -Werror)
wasm=(--target=wasm32 -nostdlib -Wl,--no-entry -Wl,--export-all)
for opt in 0 2; do
    "$cc" "${flags[@]}" -O"$opt" q31-cross-target.c test-q31-cross.c -o "$work/native"
    [[ $("$work/native") == 'Q31_PASS checks=1311026' ]]
    echo "native O$opt checks=1311026"
    "$cc" "${flags[@]}" "${wasm[@]}" -O"$opt" q31-cross-target.c -o "$work/ref.wasm"
    [[ $(node test-q31-cross.mjs "$work/ref.wasm") == 'Q31_PASS checks=1311026' ]]
    echo "Wasm O$opt checks=1311026"
done
"$cc" "${flags[@]}" -O1 -fsanitize=address,undefined -fno-sanitize-recover=all q31-cross-target.c test-q31-cross.c -o "$work/san"
[[ $("$work/san") == 'Q31_PASS checks=1311026' ]]
echo 'native ASan/UBSan checks=1311026'
for mutant in MUTANT_MISSING_CARRY MUTANT_FLOOR_FINISH; do
    case "$mutant" in MUTANT_MISSING_CARRY) check=69;; MUTANT_FLOOR_FINISH) check=72;; esac
    "$cc" "${flags[@]}" -O2 -D"$mutant" q31-cross-target.c test-q31-cross.c -o "$work/mutant"
    set +e
    "$work/mutant" > "$work/native.log" 2>&1
    rc=$?
    set -e
    [[ $rc == 1 ]]
    grep -qx "FAIL check=$check" "$work/native.log"
    "$cc" "${flags[@]}" "${wasm[@]}" -O2 -D"$mutant" q31-cross-target.c -o "$work/mutant.wasm"
    set +e
    node test-q31-cross.mjs "$work/mutant.wasm" > "$work/wasm.log" 2>&1
    rc=$?
    set -e
    [[ $rc == 1 ]]
    grep -Fq "AssertionError [ERR_ASSERTION]: check $check" "$work/wasm.log"
    echo "$mutant rejected on both targets at check=$check"
done
echo 'Q31_REFERENCE_ONLY_PASS'
