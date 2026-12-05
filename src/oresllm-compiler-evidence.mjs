// Host-side classification of compiler-stage failures; no native result
// or parity can be inferred merely because an Error object was thrown.
export function assertPinnedCompilerSha256(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) {
    throw Error('WASM parity requires exact lowercase compiler SHA-256 pin');
  }
  return value;
}
export function semanticCompilerRejection(error) {
  const message=String(error?.message||'');
  // This is specifically the snapshotted compiler-exact child returning
  // nonzero with a diagnostic. A failed clang/linker, nonexistent compiler,
  // EACCES, digest mismatch or timeout is infrastructure failure.
  const matched=/^command failed \([^\r\n)]*compiler-exact\): ([\s\S]+)$/i.exec(message);
  if (!matched) return false;
  // Some adapters serialize line breaks as literal backslash-n. Screen
  // both representations before recognizing a diagnostic.
  const diagnostics=matched[1].replace(/\\r\\n|\\n|\\r/g,'\n');
  if (/\b(?:ENOENT|EACCES|ETIMEDOUT|spawn|timed out|killed|not found|permission denied|no such file|segmentation fault|signal|out of memory|digest mismatch|sha-256 mismatch|exit 12[467]|exit 13[079]|exit 143)\b/i.test(diagnostics)) {
    return false;
  }
  // Named effects have compiler-owned modifier diagnostics. They are not
  // infrastructure failures merely because they use "forbidden"/"removed"
  // instead of "unsupported". Keep these conditional on compiler-exact and
  // the existing infrastructure-denial screen above.
  return /\b(?:syntax|unexpected|unknown|unbound|unsupported|invalid|expected|literal|identifier|parse|operator|division|separator)\b/i.test(diagnostics) ||
    /\b(?:async|critical|suspends)\b[^\r\n]{0,160}\b(?:modifier|forbidden|removed|disallowed|incompatible)\b/i.test(diagnostics);
}

// Narrow typed-scalar denial: independently execute the exact staged compiler
// with the bridge's flags. Do not accept a diagnostic substring, nonzero exit
// alone, host preflight, partial IR, signal, or unrelated executable failure.
export function exactScalarTypeRejection(error, frontend) {
  if (!error || !frontend || frontend.error || frontend.signal !== null ||
      frontend.status !== 1 || typeof frontend.stdout !== 'string' ||
      frontend.stdout.trim() !== '' || typeof frontend.stderr !== 'string' ||
      error.status !== 1 || error.signal !== null || error.code !== undefined ||
      error.cause !== undefined || typeof error.stdout !== 'string' ||
      error.stdout.trim() !== '' || typeof error.stderr !== 'string') return false;
  // Only the two known basenames may differ. Preserve the diagnostic kind,
  // byte offset, whitespace and line ending exactly; never strip arbitrary paths.
  const diagnostic = /^(oreslang-llvmc:[ \t]+arithmetic requires int, got bool at byte [0-9]+)(?: \[file: (main\.atto|source\.atto)\])?(\r?\n?)$/;
  const direct = diagnostic.exec(frontend.stderr), staged = diagnostic.exec(error.stderr);
  if (!direct || !staged || direct[0] !== frontend.stderr || staged[0] !== error.stderr ||
      direct[1] !== staged[1] || direct[3] !== staged[3] ||
      !((direct[2] === 'main.atto' && staged[2] === 'source.atto') ||
        (direct[2] === undefined && staged[2] === undefined))) return false;
  const prefix = /^command failed \([^\r\n)]*\/compiler-exact\): /;
  if (typeof error.message !== 'string' || !prefix.test(error.message)) return false;
  return error.message.replace(prefix, '') === error.stderr;
}
