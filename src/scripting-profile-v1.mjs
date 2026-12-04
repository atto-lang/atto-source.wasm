// Embeddable scripting profile v1: run AttoLang-compiled Wasm as a
// controlled extension language inside a host application (game, editor,
// database, proxy). The embedder decides exactly what a script may do.
//
// Guarantees, enforced before any guest instruction runs:
//  * Capabilities: the only allowed imports are functions from module
//    "atto_host" that the embedder granted, with an exact i64 signature
//    match. No WASI, no imported memory/table/global, no start function.
//  * Memory: must declare a maximum <= the embedder's page limit. Shared
//    and 64-bit memories are rejected.
//  * Fuel: the module is rewritten so every function entry and every loop
//    header charges one unit from a private i64 global. When fuel runs out
//    the guest traps deterministically (same point on every machine).
//    Infinite loops and unbounded recursion therefore cannot hang the host.
//  * Opcode allowlist: Wasm MVP plus sign-extension, saturating truncation,
//    bulk memory and basic reference types. SIMD, threads/atomics,
//    exceptions and tail calls are rejected (fail closed), so the
//    instrumenter never skips over instructions it does not understand.
//  * No re-entrancy: a host capability cannot call back into the script.

export class ScriptError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

const HOST_MODULE = 'atto_host';
const FUEL_EXPORT = '__atto_fuel';
const DEPTH_EXPORT = '__atto_depth_slots';
function requireDepthLimit(limit) {
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 256))
    throw new TypeError('maxCallDepth must be null or an integer in [1, 256]');
}
const MAX_MODULE_BYTES = 8 * 1024 * 1024;
const MAX_FUEL = (1n << 63n) - 1n;

function requireFuel(budget) {
  if (typeof budget !== 'bigint' || budget < 0n || budget > MAX_FUEL) {
    throw new TypeError('fuel must be a non-negative signed i64 bigint');
  }
}

function requireMemoryLimit(pages) {
  if (!Number.isInteger(pages) || pages < 0 || pages > 65536) {
    throw new TypeError('maxMemoryPages must be an integer in [0, 65536]');
  }
}
const VALTYPES = new Map([[0x7f, 'i32'], [0x7e, 'i64'], [0x7d, 'f32'], [0x7c, 'f64'], [0x7b, 'v128'], [0x70, 'funcref'], [0x6f, 'externref']]);

// ---------- LEB128 ----------
class Reader {
  constructor(bytes, pos = 0, end = bytes.length) { this.b = bytes; this.pos = pos; this.end = end; }
  byte() {
    if (this.pos >= this.end) throw new ScriptError('E_SCRIPT_MALFORMED', 'unexpected end of module');
    return this.b[this.pos++];
  }
  u32() {
    let result = 0, shift = 0, byte;
    do {
      byte = this.byte();
      if (shift === 28 && (byte & 0xf0) !== 0) throw new ScriptError('E_SCRIPT_MALFORMED', 'u32 LEB overflow');
      result |= (byte & 0x7f) << shift;
      shift += 7;
    } while (byte & 0x80);
    return result >>> 0;
  }
  sleb(maxBytes) {
    let n = 0, byte;
    do {
      byte = this.byte();
      if (++n > maxBytes) throw new ScriptError('E_SCRIPT_MALFORMED', 'signed LEB too long');
    } while (byte & 0x80);
  }
  skip(n) {
    if (this.pos + n > this.end) throw new ScriptError('E_SCRIPT_MALFORMED', 'immediate past end');
    this.pos += n;
  }
  name() {
    const len = this.u32();
    this.skip(len);
    return new TextDecoder('utf-8', { fatal: true }).decode(this.b.subarray(this.pos - len, this.pos));
  }
}

function uleb(n) {
  const out = [];
  do {
    let byte = n & 0x7f;
    n >>>= 7;
    if (n !== 0) byte |= 0x80;
    out.push(byte);
  } while (n !== 0);
  return out;
}

const encodeName = (s) => { const b = new TextEncoder().encode(s); return [...uleb(b.length), ...b]; };

// ---------- section parsing ----------
function readSections(bytes) {
  if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d ||
      bytes[4] !== 1 || bytes[5] !== 0 || bytes[6] !== 0 || bytes[7] !== 0) {
    throw new ScriptError('E_SCRIPT_MALFORMED', 'not a Wasm v1 binary');
  }
  const r = new Reader(bytes, 8);
  const sections = [];
  let lastId = 0;
  while (r.pos < bytes.length) {
    const id = r.byte();
    const size = r.u32();
    const start = r.pos;
    r.skip(size);
    if (id !== 0) {
      if (id > 12) throw new ScriptError('E_SCRIPT_UNSUPPORTED', `section ${id} is not in the scripting profile`);
      lastId = id;
    }
    sections.push({ id, start, end: start + size, order: lastId });
  }
  return sections;
}

function readValtype(r) {
  const t = r.byte();
  const name = VALTYPES.get(t);
  if (!name) throw new ScriptError('E_SCRIPT_MALFORMED', `unknown value type 0x${t.toString(16)}`);
  return name;
}

function parseTypes(bytes, sec) {
  const r = new Reader(bytes, sec.start, sec.end);
  const types = [];
  for (let n = r.u32(); n > 0; n--) {
    if (r.byte() !== 0x60) throw new ScriptError('E_SCRIPT_UNSUPPORTED', 'only function types are allowed');
    const params = []; for (let p = r.u32(); p > 0; p--) params.push(readValtype(r));
    const results = []; for (let q = r.u32(); q > 0; q--) results.push(readValtype(r));
    types.push({ params, results });
  }
  return types;
}

// ---------- instruction walker with fuel injection ----------
function blocktype(r) {
  const b = r.b[r.pos];
  if (b === 0x40 || VALTYPES.has(b)) { r.pos++; return; }
  r.sleb(5); // type index (s33)
}

function fuelCheck(g) {
  const gi = uleb(g);
  // global.get g; i64.const 1; i64.sub; global.set g;
  // global.get g; i64.const 0; i64.lt_s; if; unreachable; end
  return [0x23, ...gi, 0x42, 0x01, 0x7d, 0x24, ...gi, 0x23, ...gi, 0x42, 0x00, 0x53, 0x04, 0x40, 0x00, 0x0b];
}

// Charge a slot before a call, release it only after a normal return.
// The stack-neutral wrappers leave arguments/results and branch labels intact.
// Guest exceptions/tail calls are excluded by the existing opcode gate.
function depthCall(g) {
  const gi = uleb(g);
  return {
    before: [0x23, ...gi, 0x41, 0x01, 0x6b, 0x24, ...gi,
      0x23, ...gi, 0x41, 0x00, 0x48, 0x04, 0x40, 0x00, 0x0b],
    after: [0x23, ...gi, 0x41, 0x01, 0x6a, 0x24, ...gi],
  };
}

function instrumentBody(bytes, start, end, fuelGlobal, depthGlobal) {
  const r = new Reader(bytes, start, end);
  const out = [];
  for (let groups = r.u32(); groups > 0; groups--) { r.u32(); readValtype(r); }
  const check = fuelCheck(fuelGlobal);
  const callDepth = depthGlobal === null ? null : depthCall(depthGlobal);
  out.push(...bytes.subarray(start, r.pos), ...check);
  let depth = 1;
  while (r.pos < end) {
    const at = r.pos;
    const op = r.byte();
    switch (op) {
      case 0x02: case 0x04: blocktype(r); depth++; break;
      case 0x03: blocktype(r); depth++; out.push(...bytes.subarray(at, r.pos), ...check); continue;
      case 0x0b: depth--; break;
      case 0x00: case 0x01: case 0x05: case 0x0f: case 0x1a: case 0x1b: case 0xd1: break;
      case 0x0c: case 0x0d: case 0x10: case 0xd2: r.u32(); break;
      case 0x0e: for (let n = r.u32(); n >= 0; n--) { r.u32(); if (n === 0) break; } break;
      case 0x11: r.u32(); r.u32(); break;
      case 0x1c: for (let n = r.u32(); n > 0; n--) readValtype(r); break;
      case 0x20: case 0x21: case 0x22: case 0x23: case 0x24: case 0x25: case 0x26: r.u32(); break;
      case 0x3f: case 0x40: if (r.byte() !== 0) throw new ScriptError('E_SCRIPT_UNSUPPORTED', 'multi-memory'); break;
      case 0x41: r.sleb(5); break;
      case 0x42: r.sleb(10); break;
      case 0x43: r.skip(4); break;
      case 0x44: r.skip(8); break;
      case 0xd0: r.byte(); break;
      case 0xfc: {
        const sub = r.u32();
        if (sub <= 7) break;
        if (sub === 8) { r.u32(); r.byte(); }
        else if (sub === 9 || sub === 13 || (sub >= 15 && sub <= 17)) r.u32();
        else if (sub === 10) { r.byte(); r.byte(); }
        else if (sub === 11) r.byte();
        else if (sub === 12 || sub === 14) { r.u32(); r.u32(); }
        else throw new ScriptError('E_SCRIPT_UNSUPPORTED_OPCODE', `0xfc ${sub}`);
        break;
      }
      default:
        if (op >= 0x28 && op <= 0x3e) { r.u32(); r.u32(); break; } // memarg
        if (op >= 0x45 && op <= 0xc4) break; // numeric, incl. sign-extension
        throw new ScriptError('E_SCRIPT_UNSUPPORTED_OPCODE', `opcode 0x${op.toString(16)} is outside the scripting profile`);
    }
    if (callDepth && (op === 0x10 || op === 0x11)) {
      out.push(...callDepth.before, ...bytes.subarray(at, r.pos), ...callDepth.after);
    } else {
      out.push(...bytes.subarray(at, r.pos));
    }
  }
  if (depth !== 0) throw new ScriptError('E_SCRIPT_MALFORMED', 'unbalanced function body');
  return out;
}

function section(id, payload) { return [id, ...uleb(payload.length), ...payload]; }

/**
 * Check a module against the embedder's grants and limits and return
 * instrumented bytes plus metadata. Pure: never instantiates the guest.
 */
export function prepareScript(input, { grants = {}, maxMemoryPages = 16, maxCallDepth = null } = {}) {
  requireMemoryLimit(maxMemoryPages);
  requireDepthLimit(maxCallDepth);
  const bytes = input instanceof Uint8Array ? new Uint8Array(input) : new Uint8Array(input ?? []);
  if (bytes.length > MAX_MODULE_BYTES) throw new ScriptError('E_SCRIPT_BUDGET', 'module exceeds 8 MiB');
  const sections = readSections(bytes);
  const byId = (id) => sections.filter((s) => s.id === id);
  for (const id of [1, 2, 3, 5, 6, 7, 10]) if (byId(id).length > 1) throw new ScriptError('E_SCRIPT_MALFORMED', `duplicate section ${id}`);
  if (byId(8).length) throw new ScriptError('E_SCRIPT_UNSUPPORTED', 'start functions are not allowed: the embedder decides when code runs');
  const types = byId(1).length ? parseTypes(bytes, byId(1)[0]) : [];

  const imports = [];
  if (byId(2).length) {
    const r = new Reader(bytes, byId(2)[0].start, byId(2)[0].end);
    for (let n = r.u32(); n > 0; n--) {
      const module = r.name();
      const name = r.name();
      const kind = r.byte();
      if (kind !== 0) throw new ScriptError('E_SCRIPT_CAPABILITY', `import ${module}.${name}: only function imports are allowed`);
      const typeIndex = r.u32();
      if (module !== HOST_MODULE) throw new ScriptError('E_SCRIPT_CAPABILITY', `import ${module}.${name} is outside "${HOST_MODULE}"`);
      const grant = Object.hasOwn(grants, name) ? grants[name] : undefined;
      if (!grant) throw new ScriptError('E_SCRIPT_CAPABILITY', `capability ${name} was not granted by the embedder`);
      const t = types[typeIndex];
      const want = { params: grant.params ?? [], results: grant.results ?? [] };
      if (!t || t.params.join() !== want.params.join() || t.results.join() !== want.results.join()) {
        throw new ScriptError('E_SCRIPT_CAPABILITY', `capability ${name} has the wrong signature`);
      }
      if (![...t.params, ...t.results].every((v) => v === 'i64')) {
        throw new ScriptError('E_SCRIPT_CAPABILITY', `capability ${name} must use only i64 values`);
      }
      imports.push(name);
    }
  }
  const importedFuncs = imports.length;

  if (byId(5).length) {
    const r = new Reader(bytes, byId(5)[0].start, byId(5)[0].end);
    const count = r.u32();
    if (count > 1) throw new ScriptError('E_SCRIPT_UNSUPPORTED', 'multiple memories');
    if (count === 1) {
      const flags = r.byte();
      if (flags !== 0x01) throw new ScriptError('E_SCRIPT_MEMORY', 'memory must declare a maximum and be unshared 32-bit');
      r.u32();
      const max = r.u32();
      if (max > maxMemoryPages) throw new ScriptError('E_SCRIPT_MEMORY', `memory maximum ${max} pages exceeds limit ${maxMemoryPages}`);
    }
  }

  let definedGlobals = 0;
  let globalPayload = [];
  if (byId(6).length) {
    const g = byId(6)[0];
    const r = new Reader(bytes, g.start, g.end);
    definedGlobals = r.u32();
    globalPayload = [...bytes.subarray(r.pos, g.end)];
  }
  const fuelGlobal = definedGlobals; // no imported globals are admitted
  const depthGlobal = maxCallDepth === null ? null : fuelGlobal + 1;
  const newGlobals = [...uleb(definedGlobals + (depthGlobal === null ? 1 : 2)), ...globalPayload, 0x7e, 0x01, 0x42, 0x00, 0x0b,
    ...(depthGlobal === null ? [] : [0x7f, 0x01, 0x41, 0x00, 0x0b])];

  let exportEntries = [];
  let exportCount = 0;
  const exportedFuncs = [];
  if (byId(7).length) {
    const e = byId(7)[0];
    const r = new Reader(bytes, e.start, e.end);
    exportCount = r.u32();
    const bodyStart = r.pos;
    for (let n = exportCount; n > 0; n--) {
      const name = r.name();
      const kind = r.byte();
      const index = r.u32();
      if (name === FUEL_EXPORT || name === DEPTH_EXPORT) throw new ScriptError('E_SCRIPT_MALFORMED', `export name ${name} is reserved`);
      if (kind === 0) exportedFuncs.push({ name, index });
    }
    exportEntries = [...bytes.subarray(bodyStart, e.end)];
  }
  const newExports = [...uleb(exportCount + (depthGlobal === null ? 1 : 2)), ...exportEntries, ...encodeName(FUEL_EXPORT), 0x03, ...uleb(fuelGlobal),
    ...(depthGlobal === null ? [] : [...encodeName(DEPTH_EXPORT), 0x03, ...uleb(depthGlobal)])];

  const funcTypes = [];
  if (byId(3).length) {
    const r = new Reader(bytes, byId(3)[0].start, byId(3)[0].end);
    for (let n = r.u32(); n > 0; n--) funcTypes.push(r.u32());
  }

  let newCode = null;
  if (byId(10).length) {
    const c = byId(10)[0];
    const r = new Reader(bytes, c.start, c.end);
    const count = r.u32();
    if (count !== funcTypes.length) throw new ScriptError('E_SCRIPT_MALFORMED', 'function/code count mismatch');
    const bodies = [];
    for (let n = 0; n < count; n++) {
      const size = r.u32();
      const start = r.pos;
      r.skip(size); // bound the entire function to its original code section
      const body = instrumentBody(bytes, start, r.pos, fuelGlobal, depthGlobal);
      bodies.push(...uleb(body.length), ...body);
    }
    newCode = [...uleb(count), ...bodies];
  }

  // Validate the ORIGINAL index space before publishing any rewritten code.
  // Otherwise a formerly invalid global.get/set could become valid when the
  // injected fuel global is appended, allowing the guest to forge its budget.
  // Keep profile-specific rejection diagnostics from the policy scan above.
  if (!WebAssembly.validate(bytes)) throw new ScriptError('E_SCRIPT_MALFORMED', 'original module failed validation');

  // Re-emit in canonical order, inserting global/export sections if absent.
  const out = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  let wroteGlobal = false, wroteExport = false;
  const flushBefore = (order) => {
    if (!wroteGlobal && order > 6) { out.push(...section(6, newGlobals)); wroteGlobal = true; }
    if (!wroteExport && order > 7) { out.push(...section(7, newExports)); wroteExport = true; }
  };
  for (const s of sections) {
    if (s.id !== 0) flushBefore(s.id);
    if (s.id === 6) { out.push(...section(6, newGlobals)); wroteGlobal = true; continue; }
    if (s.id === 7) { flushBefore(7); out.push(...section(7, newExports)); wroteExport = true; continue; }
    if (s.id === 10) { out.push(...section(10, newCode)); continue; }
    out.push(s.id, ...uleb(s.end - s.start), ...bytes.subarray(s.start, s.end));
  }
  flushBefore(99);
  const instrumented = new Uint8Array(out);
  if (!WebAssembly.validate(instrumented)) throw new ScriptError('E_SCRIPT_MALFORMED', 'module failed validation after instrumentation');

  const callable = exportedFuncs
    .filter(({ index }) => index >= importedFuncs)
    .filter(({ index }) => {
      const t = types[funcTypes[index - importedFuncs]];
      return t && [...t.params, ...t.results].every((v) => v === 'i64') && t.results.length <= 1;
    })
    .map(({ name }) => name);
  return { bytes: instrumented, imports, callable };
}

/** Embedder entry point. */
export function createScriptHost({ grants = {}, maxMemoryPages = 16, defaultFuel = 1_000_000n, lifetimeFuel = null, maxCallDepth = null } = {}) {
  requireDepthLimit(maxCallDepth);
  requireFuel(defaultFuel);
  if (lifetimeFuel !== null && (typeof lifetimeFuel !== 'bigint' || lifetimeFuel < 1n || lifetimeFuel > 100_000_000n)) {
    throw new TypeError('lifetimeFuel must be null or a bigint in [1, 100000000]');
  }
  requireMemoryLimit(maxMemoryPages);
  for (const [name, g] of Object.entries(grants)) {
    if (typeof g?.fn !== 'function') throw new TypeError(`grant ${name} needs fn`);
  }
  return Object.freeze({
    async load(input) {
      const prepared = prepareScript(input, { grants, maxMemoryPages, maxCallDepth });
      let active = false;
      let remaining = lifetimeFuel;
      const hostImports = {};
      for (const name of prepared.imports) {
        const g = grants[name];
        hostImports[name] = (...args) => {
          if (reentered) throw new ScriptError('E_SCRIPT_REENTRY', 'host capability re-entered the script');
          let result;
          try { reentered = true; result = g.fn(...args); } finally { reentered = false; }
          if ((g.results ?? []).length === 0) return undefined;
          if (typeof result !== 'bigint' || BigInt.asIntN(64, result) !== result) {
            throw new ScriptError('E_SCRIPT_HOST', `capability ${name} must return an i64 bigint`);
          }
          return result;
        };
      }
      let reentered = false;
      const { instance } = await WebAssembly.instantiate(prepared.bytes, { [HOST_MODULE]: hostImports });
      const fuel = instance.exports[FUEL_EXPORT];
      const depthSlots = maxCallDepth === null ? null : instance.exports[DEPTH_EXPORT];
      return Object.freeze({
        exports: Object.freeze([...prepared.callable]),
        get remainingLifetimeFuel() { return remaining; },
        call(name, args = [], { fuel: budget = defaultFuel } = {}) {
          if (!prepared.callable.includes(name)) throw new ScriptError('E_SCRIPT_EXPORT', `no callable i64 export ${name}`);
          if (active || reentered) throw new ScriptError('E_SCRIPT_REENTRY', 'script is already running');
          requireFuel(budget); // WebAssembly.Global would silently wrap oversized BigInts.
          if (remaining === 0n) throw new ScriptError('E_SCRIPT_LIFETIME_FUEL', 'instance lifetime fuel exhausted');
          const granted = remaining === null || budget <= remaining ? budget : remaining;
          fuel.value = granted;
          if (depthSlots !== null) depthSlots.value = maxCallDepth - 1; // exported root occupies one slot
          active = true;
          try {
            const value = instance.exports[name](...args.map((a) => BigInt.asIntN(64, BigInt(a))));
            if (depthSlots !== null && depthSlots.value !== maxCallDepth - 1)
              throw new ScriptError('E_SCRIPT_DEPTH_ACCOUNTING', 'unbalanced call depth receipt');
            return { value, fuelUsed: granted - fuel.value };
          } catch (e) {
            if (e instanceof ScriptError) throw e;
            if (fuel.value < 0n) {
              throw new ScriptError(remaining !== null && granted === remaining ? 'E_SCRIPT_LIFETIME_FUEL' : 'E_SCRIPT_FUEL', `fuel exhausted after ${granted} units`);
            }
            if (depthSlots !== null && depthSlots.value < 0)
              throw new ScriptError('E_SCRIPT_DEPTH', 'configured call depth exceeded');
            if (e instanceof RangeError) throw new ScriptError('E_SCRIPT_STACK', 'guest call stack exhausted');
            if (e instanceof WebAssembly.RuntimeError) throw new ScriptError('E_SCRIPT_TRAP', e.message);
            throw new ScriptError('E_SCRIPT_HOST', e?.message ?? String(e));
          } finally {
            try {
              if (remaining !== null) {
                const unused = fuel.value;
                if (unused > granted || unused < -1n) {
                  remaining = 0n;
                  throw new ScriptError('E_SCRIPT_FUEL_ACCOUNTING', 'invalid metering receipt');
                }
                // A denied extra charge executes no guest instruction.
                remaining -= granted - (unused < 0n ? 0n : unused);
              }
            } finally {
              // Uncaught traps unwind the complete invocation. No guest EH is admitted.
              if (depthSlots !== null) depthSlots.value = 0;
              active = false;
            }
          }
        },
      });
    },
  });
}
