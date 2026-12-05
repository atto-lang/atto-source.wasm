import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));

test('explicit local npm dependency aliases resolve the same private Wasm host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atto-wasm-local-alias-'));
  try {
    const packageName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;
    assert.equal(packageName, '@oreslang/source-wasm');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: 'local-wasm-alias-fixture', private: true, type: 'module',
      dependencies: {
        '@atto-lang/source-wasm': 'file:' + root,
        '@oreslang/source-wasm': 'file:' + root,
      },
    }));
    function execute(command, args) {
      const r = spawnSync(command, args, {
        cwd: dir, shell: false, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024,
      });
      assert.ifError(r.error);
      assert.equal(r.signal, null);
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    }
    execute('npm', ['install', '--offline', '--ignore-scripts', '--no-audit',
      '--no-fund', '--package-lock=false', '--install-links=false']);
    writeFileSync(join(dir, 'consumer.mjs'), [
      "import assert from 'node:assert/strict';",
      "import * as canonical from '@atto-lang/source-wasm/src/runtime-thread-policy.mjs';",
      "import * as legacy from '@oreslang/source-wasm/src/runtime-thread-policy.mjs';",
      "assert.strictEqual(canonical, legacy);",
      "assert.strictEqual(canonical.parseThreadPolicyFlags, legacy.parseThreadPolicyFlags);",
      "for (const args of [[], ['--single-threaded'], ['--max-threads-per-space=1'], ['--single-threaded','--single-threaded']]) {",
      "  const observe = f => { try { return {value:f(args)}; } catch(e) { return {name:e.name,message:e.message}; } };",
      "  assert.deepEqual(observe(canonical.parseThreadPolicyFlags), observe(legacy.parseThreadPolicyFlags));",
      "}",
    ].join('\n'));
    execute(process.execPath, ['consumer.mjs']);
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
});
