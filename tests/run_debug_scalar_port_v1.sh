#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cc=${CLANG:-clang}
node=${NODE:-node}
flags=(--target=wasm32 -Wno-override-module -nostdlib -Wl,--no-entry -Wl,--allow-undefined)
exports=(-Wl,--export=dbg_nested -Wl,--export=dbg_branch -Wl,--export=dbg_location -Wl,--export=dbg_checked_add -Wl,--export=dbg_bool -Wl,--export=dbg_count -Wl,--export=dbg_invalid)
printf '%s\n' 'declare void @forbidden()' 'define void @entry() { call void @forbidden() ret void }' > "$work/forbidden.ll"
"$cc" "${flags[@]}" -Wl,--export=entry "$work/forbidden.ll" -o "$work/forbidden.wasm"
for opt in 0 2; do
  "$cc" "${flags[@]}" "${exports[@]}" -O"$opt" "$root/tests/debug_scalar_port_v1.ll" -o "$work/port-$opt.wasm"
  "$node" "$root/tests/debug-scalar-port-v1.node.mjs" "$work/port-$opt.wasm" "$work/forbidden.wasm"
done
