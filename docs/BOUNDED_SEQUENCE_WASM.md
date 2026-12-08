# Bounded sequence Wasm compiler ABI qualification

This adapter accepts an explicitly supplied compiler Wasm and SHA-256, checks the exact shared fixture blobs, invokes compiler ABI 2, validates and executes emitted guest modules, and checks repeat compilation and external signed i64 inputs. The compiler remains Rust-authored; this is a separate wasm32-hosted compiler execution path, not an independent frontend. No publication or release approval is implied. Local panic 10 is profile-specific. No general zero-GC claim.
