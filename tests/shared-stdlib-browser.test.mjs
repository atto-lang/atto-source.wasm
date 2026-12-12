import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createCompiler, verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';

const required = process.env.ATTO_SHARED_STDLIB_BROWSER_REQUIRED === '1';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function runWithoutImports(bytes) {
  const guest = new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(guest), []);
  return new WebAssembly.Instance(guest, {}).exports.main();
}

test('the pinned browser compiler embeds the shared comparator and keeps reserved imports closed',
  {skip: !required}, async () => {
    const {ATTO_BROWSER_COMPILER: path, ATTO_BROWSER_COMPILER_SHA256: digest,
      ATTO_BROWSER_COMPILER_HEAD: head, ATTO_BROWSER_COMPILER_TREE: tree} = process.env;
    assert.ok(path, 'browser compiler file is required');
    assert.match(digest ?? '', /^[a-f0-9]{64}$/);
    assert.match(head ?? '', /^[a-f0-9]{40}$/);
    assert.match(tree ?? '', /^[a-f0-9]{40}$/);
    const bytes = await readFile(path);
    await verifyCompilerBytes(bytes, digest, bytes.length);
    assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)), []);
    const compiler = await createCompiler(bytes);

    const fixture = await readFile(new URL('./fixtures/shared-stdlib/core_cmp.atto', import.meta.url));
    assert.equal(sha256(fixture), 'b384433868ebf6502fa37385bd09fc7d654ee8b542226ac6ef86ddc4b3da9fdd');
    const source = fixture.toString('utf8');
    const result = compiler.compile(source, 'wasm');
    assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
    assert.equal(runWithoutImports(result.wasm), 42n);

    const shadow = 'define module cmp as pub fnc compare(int a, int b): int { return 7; } end';
    const project = compiler.compileProject([['main.atto', source], ['atto.core/cmp.atto', shadow]]);
    assert.equal(project.ok, true, JSON.stringify(project.diagnostics));
    assert.equal(runWithoutImports(project.wasm), 42n);

    for (const selector of ['atto.core/missing', 'atto.core/../cmp', 'atto.std/missing']) {
      const name = selector.split('/').at(-1);
      const denied = compiler.compile(
        'import module ' + name + ' from "' + selector + '"; pub fnc main(): int { return 42; }', 'wasm');
      assert.equal(denied.ok, false, selector);
      assert.equal('wasm' in denied, false);
      assert.match(denied.diagnostics[0].message, /unknown compiler-owned/);
    }

    const hosted = compiler.compile(
      'import module io from "atto.std/io"; pub fnc main(): int { io.write_int(1); return 42; }', 'wasm');
    assert.equal(hosted.ok, true, JSON.stringify(hosted.diagnostics));
    const hostedGuest = new WebAssembly.Module(hosted.wasm);
    assert.ok(WebAssembly.Module.imports(hostedGuest).some(entry => entry.module === 'atto'));
    assert.throws(() => new WebAssembly.Instance(hostedGuest, {}), /import/i);
    console.log(JSON.stringify({result: 42, imports: 0, compiler_commit: head, compiler_tree: tree,
      compiler_sha256: digest, guest_sha256: sha256(result.wasm), guest_source_sha256: sha256(fixture)}));
  });
