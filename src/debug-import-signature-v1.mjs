// Restricted scalar diagnostic ABI inspection. The caller must first compile
// the exact same immutable byte snapshot with WebAssembly.Module. This is
// not a general Wasm validator, a sandbox, or an authorization mechanism.
export function require_debug_import_signature_v1(bytes) {
  const reject = () => { throw new TypeError('DBG_IMPORT_SIGNATURE'); };
  if (!(bytes instanceof Uint8Array) || bytes.length < 8 || bytes.length > (1 << 20)) reject();
  let pos = 8;
  const reader = end => ({
    byte() { if (pos >= end) reject(); return bytes[pos++]; },
    u32() {
      let value = 0;
      for (let i = 0; i < 5; ++i) {
        const b = this.byte();
        if (i === 4 && b > 15) reject();
        value += (b & 127) * 2 ** (7 * i);
        if (!(b & 128)) return value;
      }
      reject();
    },
    name(expected) {
      if (this.u32() !== expected.length) reject();
      for (let i = 0; i < expected.length; ++i) if (this.byte() !== expected.charCodeAt(i)) reject();
    }
  });
  // Only plain numeric function types are admitted by this pilot. Reference,
  // GC, SIMD and recursive type encodings need a separate reviewed ABI.
  const numeric = b => b === 0x7f || b === 0x7e || b === 0x7d || b === 0x7c;
  let matches = null, imported = false;
  while (pos < bytes.length) {
    const whole = reader(bytes.length);
    const id = whole.byte(), length = whole.u32(), end = pos + length;
    if (end > bytes.length) reject();
    const r = reader(end);
    if (id === 8) reject(); // No instantiation-time guest execution.
    if (id === 1) {
      if (matches !== null) reject();
      const count = r.u32();
      if (count > 4096) reject();
      matches = new Uint8Array(count);
      for (let i = 0; i < count; ++i) {
        if (r.byte() !== 0x60) reject();
        const n = r.u32();
        if (n > 256) reject();
        let ok = n === 3;
        for (let j = 0; j < n; ++j) {
          const b = r.byte();
          if (!numeric(b)) reject();
          if (b !== (j === 2 ? 0x7e : 0x7f)) ok = false;
        }
        const results = r.u32();
        if (results > 256) reject();
        for (let j = 0; j < results; ++j) if (!numeric(r.byte())) reject();
        matches[i] = ok && results === 0 ? 1 : 0;
      }
      if (pos !== end) reject();
    } else if (id === 2) {
      if (imported || matches === null || r.u32() !== 1) reject();
      r.name('env'); r.name('debug_emit');
      if (r.byte() !== 0 || matches[r.u32()] !== 1 || pos !== end) reject();
      imported = true;
    }
    pos = end;
  }
  if (!imported) reject();
}
