import test from 'node:test';
import assert from 'node:assert/strict';
import { createScriptHost, prepareScript, ScriptError } from '../src/scripting-profile-v1.mjs';

// ---- minimal Wasm binary assembler for test modules ----
const uleb = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return o; };
const vec = (items) => [...uleb(items.length), ...items.flat()];
const name = (s) => vec([...new TextEncoder().encode(s)].map((b) => [b]));
const sec = (id, payload) => [id, ...uleb(payload.length), ...payload];
const I64 = 0x7e;
const fn = (params, results) => [0x60, ...vec(params.map((p) => [p])), ...vec(results.map((r) => [r]))];
const body = (locals, code) => { const b = [...vec(locals), ...code, 0x0b]; return [...uleb(b.length), ...b]; };
function module({ types = [], imports = [], funcs = [], memory = null, table = null, elements = null, exports = [], start = null, codes = [] }) {
  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...(types.length ? sec(1, vec(types)) : []),
    ...(imports.length ? sec(2, vec(imports.map(([m, f, t]) => [...name(m), ...name(f), 0x00, ...uleb(t)]))) : []),
    ...(funcs.length ? sec(3, vec(funcs.map((t) => uleb(t)))) : []),
    ...(table ? sec(4, vec([table])) : []),
    ...(memory ? sec(5, vec([memory])) : []),
    ...(exports.length ? sec(7, vec(exports.map(([n, i]) => [...name(n), 0x00, ...uleb(i)]))) : []),
    ...(start !== null ? sec(8, uleb(start)) : []),
    ...(elements ? sec(9, vec(elements)) : []),
    ...(codes.length ? sec(10, vec(codes)) : []),
  ]);
}

// sum(n) = n + (n-1) + ... + 1 via a loop
const SUM = module({
  types: [fn([I64], [I64])], funcs: [0], exports: [['sum', 0]],
  codes: [body([[1, I64]], [
    0x03, 0x40,
    0x20, 1, 0x20, 0, 0x7c, 0x21, 1,
    0x20, 0, 0x42, 1, 0x7d, 0x22, 0, 0x42, 0, 0x52, 0x0d, 0,
    0x0b,
    0x20, 1,
  ])],
});
const SPIN = module({ types: [fn([], [])], funcs: [0], exports: [['spin', 0]], codes: [body([], [0x03, 0x40, 0x0c, 0, 0x0b])] });
const RECURSE = module({ types: [fn([I64], [I64])], funcs: [0], exports: [['down', 0]], codes: [body([], [0x20, 0, 0x10, 0])] });
const TRAP = module({ types: [fn([], [])], funcs: [0], exports: [['boom', 0]], codes: [body([], [0x00])] });
// get(x) + 1 via the granted capability, logging the input first
const HOSTED = module({
  types: [fn([I64], [I64]), fn([I64], [])],
  imports: [['atto_host', 'get', 0], ['atto_host', 'log', 1]],
  funcs: [0], exports: [['bump', 2]],
  codes: [body([], [0x20, 0, 0x10, 1, 0x20, 0, 0x10, 0, 0x42, 1, 0x7c])],
});

const code = async (fn) => { try { await fn(); } catch (e) { return e instanceof ScriptError ? e.code : `other:${e}`; } return 'no-error'; };

test('instrumented scripts compute correctly and report deterministic fuel', async () => {
  const script = await createScriptHost().load(SUM);
  assert.deepEqual(script.exports, ['sum']);
  const r = script.call('sum', [10n]);
  assert.equal(r.value, 55n);
  assert.equal(r.fuelUsed, 11n, '1 function entry + 10 loop headers');
  assert.deepEqual(script.call('sum', [10n]), r, 'same input, same fuel');
  assert.equal(script.call('sum', [1000n]).fuelUsed, 1001n);
});

test('infinite loops and unbounded recursion exhaust fuel instead of hanging', async () => {
  const host = createScriptHost();
  const spin = await host.load(SPIN);
  assert.equal(await code(() => spin.call('spin', [], { fuel: 100000n })), 'E_SCRIPT_FUEL');
  const down = await host.load(RECURSE);
  assert.equal(await code(() => down.call('down', [1n], { fuel: 500n })), 'E_SCRIPT_FUEL');
  assert.equal(await code(() => down.call('down', [1n], { fuel: 10n ** 12n })), 'E_SCRIPT_STACK');
  // The instance stays usable after a fuel trap.
  const sum = await host.load(SUM);
  assert.equal(await code(() => sum.call('sum', [100n], { fuel: 50n })), 'E_SCRIPT_FUEL');
  assert.equal(sum.call('sum', [3n]).value, 6n);
});

test('granted capabilities are the only door to the host', async () => {
  const log = [];
  const host = createScriptHost({
    grants: {
      get: { params: ['i64'], results: ['i64'], fn: (k) => k * 100n },
      log: { params: ['i64'], results: [], fn: (v) => { log.push(v); } },
    },
  });
  const script = await host.load(HOSTED);
  assert.equal(script.call('bump', [7n]).value, 701n);
  assert.deepEqual(log, [7n]);

  const badReturn = createScriptHost({
    grants: { get: { params: ['i64'], results: ['i64'], fn: () => 2n ** 70n }, log: { params: ['i64'], results: [], fn() {} } },
  });
  const s2 = await badReturn.load(HOSTED);
  assert.equal(await code(() => s2.call('bump', [1n])), 'E_SCRIPT_HOST');
});

test('capability manifest rejects ungranted, foreign and mistyped imports before instantiation', async () => {
  const only = (grants) => () => prepareScript(HOSTED, { grants });
  const log = { params: ['i64'], results: [], fn() {} };
  assert.equal(await code(only({ log })), 'E_SCRIPT_CAPABILITY');
  assert.equal(await code(only({ get: { params: ['i64'], results: [], fn() {} }, log })), 'E_SCRIPT_CAPABILITY');
  const wasi = module({ types: [fn([I64], [])], imports: [['wasi_snapshot_preview1', 'fd_write', 0]] });
  assert.equal(await code(() => prepareScript(wasi, { grants: { fd_write: { params: ['i64'], results: [], fn() {} } } })), 'E_SCRIPT_CAPABILITY');
  const memImport = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sec(2, vec([[...name('atto_host'), ...name('mem'), 0x02, 0x00, 0x01]]))]);
  assert.equal(await code(() => prepareScript(memImport)), 'E_SCRIPT_CAPABILITY');
});

test('memory limits, start functions and out-of-profile opcodes fail closed', async () => {
  const mem = (m) => module({ types: [fn([], [])], funcs: [0], memory: m, codes: [body([], [])] });
  assert.equal(await code(() => prepareScript(mem([0x00, 1]))), 'E_SCRIPT_MEMORY', 'no maximum');
  assert.equal(await code(() => prepareScript(mem([0x01, 1, 64]), { maxMemoryPages: 16 })), 'E_SCRIPT_MEMORY');
  assert.equal(await code(() => prepareScript(mem([0x03, 1, 2]))), 'E_SCRIPT_MEMORY', 'shared');
  assert.ok(prepareScript(mem([0x01, 1, 16])).bytes.length > 0);
  const withStart = module({ types: [fn([], [])], funcs: [0], start: 0, codes: [body([], [])] });
  assert.equal(await code(() => prepareScript(withStart)), 'E_SCRIPT_UNSUPPORTED');
  const simd = module({ types: [fn([], [])], funcs: [0], codes: [body([], [0xfd, 0x0c, ...new Array(16).fill(0), 0x1a])] });
  assert.equal(await code(() => prepareScript(simd)), 'E_SCRIPT_UNSUPPORTED_OPCODE');
  const tailCall = module({ types: [fn([], [])], funcs: [0], codes: [body([], [0x12, 0])] });
  assert.equal(await code(() => prepareScript(tailCall)), 'E_SCRIPT_UNSUPPORTED_OPCODE');
  assert.equal(await code(() => prepareScript(new Uint8Array([1, 2, 3]))), 'E_SCRIPT_MALFORMED');
});

test('traps are contained and reported, exports are restricted to i64 functions', async () => {
  const host = createScriptHost();
  const boom = await host.load(TRAP);
  assert.deepEqual(boom.exports, ['boom']);
  assert.equal(await code(() => boom.call('boom')), 'E_SCRIPT_TRAP');
  assert.equal(await code(() => boom.call('missing')), 'E_SCRIPT_EXPORT');
  const f32 = module({ types: [fn([0x7d], [])], funcs: [0], exports: [['f', 0]], codes: [body([], [])] });
  assert.deepEqual((await host.load(f32)).exports, []);
});

test('instrumentation preserves the rest of the module and reserves the fuel export', async () => {
  const p = prepareScript(SUM);
  assert.ok(WebAssembly.validate(p.bytes));
  const exports = WebAssembly.Module.exports(new WebAssembly.Module(p.bytes)).map((e) => `${e.name}:${e.kind}`);
  assert.deepEqual(exports.sort(), ['__atto_fuel:global', 'sum:function']);
  const clash = module({ types: [fn([], [])], funcs: [0], exports: [['__atto_fuel', 0]], codes: [body([], [])] });
  assert.equal(await code(() => prepareScript(clash)), 'E_SCRIPT_MALFORMED');
});

test('signed i64 fuel admission is exact and rejects wrapping budgets before execution', async () => {
  const host = createScriptHost();
  const sum = await host.load(SUM);
  assert.equal(await code(() => sum.call('sum', [3n], { fuel: 0n })), 'E_SCRIPT_FUEL');
  assert.equal(await code(() => sum.call('sum', [3n], { fuel: 3n })), 'E_SCRIPT_FUEL');
  assert.deepEqual(sum.call('sum', [3n], { fuel: 4n }), { value: 6n, fuelUsed: 4n });
  assert.deepEqual(sum.call('sum', [3n], { fuel: (1n << 63n) - 1n }), { value: 6n, fuelUsed: 4n });
  for (const fuel of [-1n, 1n << 63n, 1n << 64n, (1n << 64n) + 4n, 4, NaN]) {
    assert.throws(() => sum.call('sum', [3n], { fuel }), TypeError);
    assert.throws(() => createScriptHost({ defaultFuel: fuel }), TypeError);
  }
  assert.deepEqual(sum.call('sum', [3n], { fuel: 4n }), { value: 6n, fuelUsed: 4n });
});

test('invalid guest global indices cannot become valid fuel reads or writes after rewriting', async () => {
  for (const instructions of [
    [0x23, 0x00, 0x1a],       // global.get 0; drop
    [0x42, 0x7f, 0x24, 0x00], // i64.const -1; global.set 0
  ]) {
    const forged = module({ types: [fn([], [])], funcs: [0], exports: [['forge', 0]], codes: [body([], instructions)] });
    assert.equal(WebAssembly.validate(forged), false, 'invalid before adding a global');
    assert.equal(await code(() => prepareScript(forged)), 'E_SCRIPT_MALFORMED');
    assert.equal(await code(() => createScriptHost().load(forged)), 'E_SCRIPT_MALFORMED');
  }
});

test('invalid memory limit configuration fails closed', () => {
  for (const maxMemoryPages of [NaN, Infinity, -1, 1.5, 65537, '16']) {
    assert.throws(() => prepareScript(SUM, { maxMemoryPages }), TypeError);
    assert.throws(() => createScriptHost({ maxMemoryPages }), TypeError);
  }
});

test('code body lengths cannot escape the original code section', async () => {
  const malformed = module({ types: [fn([], [])], funcs: [0], codes: [[100, 0, 0x0b]] });
  assert.equal(await code(() => prepareScript(malformed)), 'E_SCRIPT_MALFORMED');
});

test('instance lifetime fuel cannot refill across successful or exhausted calls', async () => {
  const host = createScriptHost({ lifetimeFuel: 10n });
  const sum = await host.load(SUM);
  assert.equal(sum.remainingLifetimeFuel, 10n);
  assert.equal(sum.call('sum', [3n]).fuelUsed, 4n);
  assert.equal(sum.remainingLifetimeFuel, 6n);
  assert.equal(await code(() => sum.call('sum', [3n], { fuel: 2n })), 'E_SCRIPT_FUEL');
  assert.equal(sum.remainingLifetimeFuel, 4n);
  assert.equal(sum.call('sum', [3n], { fuel: (1n << 63n) - 1n }).fuelUsed, 4n);
  for (let i = 0; i < 32; i++) {
    assert.equal(await code(() => sum.call('sum', [1n], { fuel: 100n })), 'E_SCRIPT_LIFETIME_FUEL');
    assert.equal(sum.remainingLifetimeFuel, 0n);
  }
  const peer = await host.load(SUM);
  assert.equal(peer.remainingLifetimeFuel, 10n);
  assert.equal(peer.call('sum', [1n]).fuelUsed, 2n);
  assert.equal(peer.remainingLifetimeFuel, 8n);
});
test('lifetime exhaustion during infinite loop is terminal', async () => {
  const spin = await createScriptHost({ lifetimeFuel: 7n }).load(SPIN);
  assert.equal(await code(() => spin.call('spin', [], { fuel: 1000n })), 'E_SCRIPT_LIFETIME_FUEL');
  assert.equal(spin.remainingLifetimeFuel, 0n);
  assert.equal(await code(() => spin.call('spin')), 'E_SCRIPT_LIFETIME_FUEL');
});
test('ordinary guest and host traps debit lifetime fuel', async () => {
  const boom = await createScriptHost({ lifetimeFuel: 2n }).load(TRAP);
  for (const left of [1n, 0n]) {
    assert.equal(await code(() => boom.call('boom')), 'E_SCRIPT_TRAP');
    assert.equal(boom.remainingLifetimeFuel, left);
  }
  assert.equal(await code(() => boom.call('boom')), 'E_SCRIPT_LIFETIME_FUEL');
  const script = await createScriptHost({ lifetimeFuel: 2n, grants: {
    get: { params: ['i64'], results: ['i64'], fn: () => { throw new Error('denied'); } },
    log: { params: ['i64'], results: [], fn() {} },
  }}).load(HOSTED);
  for (const left of [1n, 0n]) {
    assert.equal(await code(() => script.call('bump', [1n])), 'E_SCRIPT_HOST');
    assert.equal(script.remainingLifetimeFuel, left);
  }
  assert.equal(await code(() => script.call('bump', [1n])), 'E_SCRIPT_LIFETIME_FUEL');
});
test('invalid lifetime configuration and zero invocation fuel fail closed', async () => {
  for (const lifetimeFuel of [0n, -1n, 100000001n, 1, NaN])
    assert.throws(() => createScriptHost({ lifetimeFuel }), TypeError);
  const script = await createScriptHost({ lifetimeFuel: 4n }).load(SUM);
  assert.equal(await code(() => script.call('sum', [3n], { fuel: 0n })), 'E_SCRIPT_FUEL');
  assert.equal(script.remainingLifetimeFuel, 4n);
  assert.throws(() => script.call('sum', [3n], { fuel: -1n }), TypeError);
  assert.equal(script.remainingLifetimeFuel, 4n);
  assert.equal(script.call('sum', [3n]).fuelUsed, 4n);
  assert.equal(script.remainingLifetimeFuel, 0n);
});

const FINITE_DEPTH = module({ types: [fn([I64], [I64])], funcs: [0], exports: [['down', 0]], codes: [
  body([], [0x20,0,0x50,0x04,0x40,0x42,7,0x0f,0x0b,0x20,0,0x42,1,0x7d,0x10,0])
] });
const INDIRECT_DEPTH = module({ types: [fn([I64], [I64])], funcs: [0], table: [0x70,0,1], elements: [[0,0x41,0,0x0b,1,0]], exports: [['down',0]], codes: [
  body([], [0x20,0,0x50,0x04,0x40,0x42,7,0x0f,0x0b,0x20,0,0x42,1,0x7d,0x41,0,0x11,0,0])
] });
test('explicit depth boundary covers direct and indirect calls and early returns', async () => {
  for (const bytes of [FINITE_DEPTH, INDIRECT_DEPTH]) {
    assert(WebAssembly.validate(bytes));
    const script = await createScriptHost({maxCallDepth: 4, lifetimeFuel: 20n}).load(bytes);
    assert.deepEqual(script.call('down',[3n]), {value:7n,fuelUsed:4n});
    assert.equal(await code(() => script.call('down',[4n])), 'E_SCRIPT_DEPTH');
    assert.equal(script.remainingLifetimeFuel,12n);
    assert.deepEqual(script.call('down',[0n]), {value:7n,fuelUsed:1n});
    assert.equal(script.remainingLifetimeFuel,11n);
  }
});
test('returned call slots are reusable across sibling calls and host capabilities', async () => {
  const siblings = module({types:[fn([], [I64])],funcs:[0,0],exports:[['pair',0]],codes:[
    body([], [0x10,1,0x10,1,0x7c]), body([], [0x42,5,0x0c,0])
  ]});
  const script = await createScriptHost({maxCallDepth:2}).load(siblings);
  assert.deepEqual(script.call('pair'),{value:10n,fuelUsed:3n});
  const calls=[];
  const host = await createScriptHost({maxCallDepth:2, grants:{
    log:{params:['i64'],results:[],fn:v=>calls.push(v)},
    get:{params:['i64'],results:['i64'],fn:v=>v}
  }}).load(HOSTED);
  assert.equal(host.call('bump',[2n]).value,3n);
  assert.deepEqual(calls,[2n]);
});
test('root depth one, reserved depth authority and configuration are fail closed', async () => {
  for(const maxCallDepth of [0,-1,257,1.5,NaN,'4']) {
    assert.throws(()=>prepareScript(SUM,{maxCallDepth}),TypeError);
    assert.throws(()=>createScriptHost({maxCallDepth}),TypeError);
  }
  const root=await createScriptHost({maxCallDepth:1}).load(FINITE_DEPTH);
  assert.equal(root.call('down',[0n]).value,7n);
  assert.equal(await code(()=>root.call('down',[1n])), 'E_SCRIPT_DEPTH');
  assert.equal(root.call('down',[0n]).value,7n);
  const clash=module({types:[fn([],[])],funcs:[0],exports:[['__atto_depth_slots',0]],codes:[body([],[])]});
  assert.equal(await code(()=>prepareScript(clash,{maxCallDepth:2})), 'E_SCRIPT_MALFORMED');
  const forged=module({types:[fn([],[])],funcs:[0],codes:[body([], [0x41,1,0x24,1])]});
  assert.equal(await code(()=>prepareScript(forged,{maxCallDepth:2})), 'E_SCRIPT_MALFORMED');
});
