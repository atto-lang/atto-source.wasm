(module
 (import "atto" "print_i64" (func $print (param i64)))
 (import "atto" "print_newline" (func $nl))
 (import "atto" "sequence_heap32_budget" (global i32))
 (import "atto" "sequence_heap32_memory" (memory 1 1))
 (func (export "main") (result i32) (i32.const 0))
 (func (export "__atto_sequence_run") (param i64) (result i32)
  (i32.store8 (i32.const 65535) (i32.const 255))
  unreachable))
