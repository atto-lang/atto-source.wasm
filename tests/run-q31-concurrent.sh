#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc=${CLANG:-clang}; cxx=${CLANGXX:-clang++}
for mode in O0 O2 san; do
    opts=(-"$mode")
    if [[ $mode == san ]]; then opts=(-O1 -g -fsanitize=address,undefined -fno-sanitize-recover=all); fi
    for src in q31-coverage-reference q31-input-bound-reference; do
        "$cc" -std=c11 -Wall -Wextra -Werror "${opts[@]}" -Dmain="${src//-/_}_cli" -c "$src.c" -o "$work/$src.o"
    done
    "$cxx" -std=c++17 -Wall -Wextra -Wpedantic -Werror -pthread "${opts[@]}" test-q31-concurrent.cpp "$work/"*.o -o "$work/test"
    timeout 40 "$work/test"
done
