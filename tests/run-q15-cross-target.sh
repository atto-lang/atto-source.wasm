#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source=q15-pair-cross-target.c
[[ $(git hash-object "$source") == 011da02aeb6d475e86a15732ff6100b41a0bf0ae ]]
[[ $(uname -m) == x86_64 ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc=${CLANG:-clang}
wasm_check() {
    node -e 'const [file,expected]=process.argv.slice(1);const mod=new WebAssembly.Module(require("fs").readFileSync(file));const instance=new WebAssembly.Instance(mod);const actual=instance.exports.run_q15_pair_parity();if(actual!==Number(expected))throw Error(`expected ${expected}, got ${actual}`);console.log(actual)' "$1" "$2"
}
for opt in 0 2; do
    "$cc" -std=c11 -Wall -Wextra -Werror -msse2 -O"$opt" "$source" -o "$work/native"
    [[ $("$work/native") == 339685 ]]
    echo "native SSE2 O$opt checks=339685"
    "$cc" --target=wasm32 -std=c11 -Wall -Wextra -Werror -msimd128 -O"$opt" -nostdlib -Wl,--no-entry -Wl,--export=run_q15_pair_parity "$source" -o "$work/guest.wasm"
    [[ $(wasm_check "$work/guest.wasm" 339685) == 339685 ]]
    echo "Wasm SIMD O$opt checks=339685"
done
"$cc" -std=c11 -Wall -Wextra -Werror -msse2 -O1 -fsanitize=address,undefined -fno-sanitize-recover=all "$source" -o "$work/san"
[[ $("$work/san") == 339685 ]]
echo 'native ASan/UBSan checks=339685'
"$cc" -std=c11 -Wall -Wextra -Werror -msse2 -O2 -DMUTANT_NAIVE_SIGN_EXTEND "$source" -o "$work/mutant"
set +e
observed=$("$work/mutant")
rc=$?
set -e
[[ $rc == 1 && $observed == 0 ]]
"$cc" --target=wasm32 -std=c11 -Wall -Wextra -Werror -msimd128 -O2 -DMUTANT_NAIVE_SIGN_EXTEND -nostdlib -Wl,--no-entry -Wl,--export=run_q15_pair_parity "$source" -o "$work/mutant.wasm"
[[ $(wasm_check "$work/mutant.wasm" 0) == 0 ]]
echo 'both naive sign-extension mutants rejected; reference-only parity PASS'
