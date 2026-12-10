;; Fixed closed owner pair witness. This is a generated-code target fixture,
;; not an arbitrary Wasm sandbox or production Atto compiler integration.
;; Private, unshared one-page memory; no exported memory, imports or callbacks.
;; 256 i64 left cells at 0, 256 i64 right cells at 2048.
(module
  (memory 1 1)
  (global $owner (mut i64) (i64.const 0))
  (global $generation (mut i64) (i64.const 1))
  (global $length (mut i32) (i32.const 0))
  (global $capacity (mut i32) (i32.const 0))
  (global $closed (mut i32) (i32.const 0))
  (func $require (param $ok i32)
    local.get $ok
    i32.eqz
    if unreachable end)
  (func $check (param $identity i64) (param $epoch i64)
    global.get $owner i64.eqz i32.eqz call $require
    global.get $closed i32.eqz call $require
    local.get $identity global.get $owner i64.eq call $require
    local.get $epoch global.get $generation i64.eq call $require)
  (func $cell (param $row i32) (param $field i32) (result i32)
    local.get $row global.get $length i32.lt_u call $require
    local.get $field i32.const 2 i32.lt_u call $require
    local.get $row i32.const 8 i32.mul
    local.get $field i32.const 2048 i32.mul i32.add)
  (func (export "init") (param $identity i64) (param $capacity_in i32)
    global.get $owner i64.eqz call $require
    local.get $identity i64.eqz i32.eqz call $require
    local.get $capacity_in i32.const 1 i32.ge_u call $require
    local.get $capacity_in i32.const 256 i32.le_u call $require
    local.get $identity global.set $owner
    local.get $capacity_in global.set $capacity)
  (func (export "append") (param $identity i64) (param $epoch i64) (param $row i32)
      (param $x i64) (param $y i64) (result i64)
    local.get $identity local.get $epoch call $check
    local.get $row global.get $length i32.eq call $require
    local.get $row global.get $capacity i32.lt_u call $require
    global.get $generation i64.const -1 i64.ne call $require
    ;; All guards precede writes. Fixed private memory and checked capacity
    ;; guarantee these stores do not trap. No intervening guest reentry.
    local.get $row i32.const 8 i32.mul local.get $x i64.store
    local.get $row i32.const 8 i32.mul i32.const 2048 i32.add local.get $y i64.store
    global.get $length i32.const 1 i32.add global.set $length
    global.get $generation i64.const 1 i64.add global.set $generation
    global.get $generation)
  (func (export "read") (param $identity i64) (param $epoch i64) (param $row i32) (param $field i32) (result i64)
    local.get $identity local.get $epoch call $check
    local.get $row local.get $field call $cell i64.load)
  (func (export "write") (param $identity i64) (param $epoch i64) (param $row i32)
      (param $field i32) (param $value i64)
    local.get $identity local.get $epoch call $check
    ;; Field 1 is immutable after initialization.
    local.get $field i32.eqz call $require
    local.get $row local.get $field call $cell local.get $value i64.store)
  (func (export "close") (param $identity i64) (param $epoch i64)
    local.get $identity local.get $epoch call $check
    i32.const 0 i32.const 0 i32.const 4096 memory.fill
    i32.const 0 global.set $length
    i32.const 1 global.set $closed))
