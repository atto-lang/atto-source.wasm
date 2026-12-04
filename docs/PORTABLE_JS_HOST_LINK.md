# Portable JavaScript host linking (experimental trusted embedding)

This is an opt-in helper for already trusted core-Wasm modules, not an admission path for untrusted tenants. It does not modify the existing import-free scalar or browser guest ABIs, and does not implement Atto source syntax. Host functions may perform arbitrary work within their own authority; the helper does not authenticate signatures, bound execution, or sandbox them. JS engine memory is not covered by a zero-guest-GC guarantee, and compilation by a JS Wasm engine is not strict native AOT.

Use ESM as the portable host layer. The trusted application's normal module loader resolves dependencies before binding explicit names:

```js
import {linkScalarHostImports} from './src/portable-host-link.mjs';
import {answer, offset} from './tests/fixtures/portable-host-values.mjs';
const imports = linkScalarHostImports(wasmModule, [
  {namespace:'host.math', name:'answer', kind:'function', value:answer},
  {namespace:'host.globals', name:'offset', kind:'global', value:offset}
]);
const instance = new WebAssembly.Instance(wasmModule, imports);
```

The linker creates null-prototype import namespaces, rejects missing, extra, repeated or wrong-kind bindings, and constructs immutable signed i64 globals from BigInt snapshots. The engine validates global types/mutability; JS function signatures/coercion are not an ABI verifier. Never pass an untrusted grant bag or module to this helper. The guest cannot select a module URL, import arbitrary JS, or access globalThis. There is no automatic environment-variable, process, filesystem, network, object reference or mutable global grant.

## Runtime matrix

- Node 22 and 24, Bun 1.3, Deno 2: the dedicated workflow runs the same real core-Wasm fixture and host checks. Local relative ESM, dynamic ESM import, node:path compatibility, TextEncoder/Decoder, WebCrypto and explicit immutable i64 snapshots are exercised. Browser execution of this new helper is a target, not an executed claim.
- Node builtins and npm package exports, Bun-specific APIs, Deno npm:/jsr: specifiers and import maps must be resolved by trusted runtime-specific adapters, not by a guest string passed to import(). Only node:path is presently exercised.
- The test assembles a small core-Wasm binary directly, not compiler output. Actual .atto source-level import/global lowering, typed manifest and ABI signatures, runtime-specific grants, browser/worker coverage, cancellation, tenant isolation and Deno permission denial are separate acceptance gates. Do not interpret these tests as compiler parity.

## Related work

Coordinate the bounded scripting profile in #402 (which intentionally rejects imported globals) and declarative public export metadata in #246. Keep this trusted helper distinct; any future untrusted profile must verify exact compiler-produced import signatures, capability grants, fuel/deadline and memory limits. Coordinate source import/linker syntax with atto-source.rs and atto-source.js; no new guest syntax is proposed here.

## Reproduction

```sh
node --test tests/portable-host-link.test.mjs
bun test tests/portable-host-link.test.mjs
deno test tests/portable-host-link.test.mjs
```
