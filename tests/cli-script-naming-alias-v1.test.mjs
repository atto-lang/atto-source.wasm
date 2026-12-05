import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const scripts = ['compile:atto', 'compile:ores'];

test('canonical Wasm bridge script retains historical entry', () => {
  assert.equal(pkg.scripts[scripts[0]], pkg.scripts[scripts[1]]);
  assert.equal(pkg.scripts[scripts[1]], 'node scripts/compile-ores.mjs');
});

test('npm script aliases preserve bridge observations in bounded CLI cases', () => {
  function run(name, argv) {
    const result = spawnSync('npm', ['--silent', 'run', name, '--', ...argv], {
      cwd: root, shell: false, timeout: 30000, maxBuffer: 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.notEqual(result.status, null);
    return {status: result.status, stdout: result.stdout, stderr: result.stderr};
  }
  const cases = [
    [['--venv-compiler-facts-v1'], 0],
    [['--venv-compiler-facts-v1', 'extra'], 1],
    [['--help'], 1],
    [['--version'], 1],
    [['--unknown'], 1],
    [['--source=path with spaces é.atto', '--source=duplicate.atto'], 1],
    [[''], 1],
  ];
  for (const [argv, expected] of cases) {
    const canonical = run(scripts[0], argv);
    const legacy = run(scripts[1], argv);
    assert.deepEqual(canonical, legacy, JSON.stringify(argv));
    assert.equal(canonical.status, expected, JSON.stringify(argv));
    if (expected === 0) {
      assert.match(canonical.stdout.toString(), /^atto-compiler-facts-v1\nbackend=wasm\n/);
      assert.match(canonical.stdout.toString(), /compiler_execution=not-authorized\n/);
    }
  }
});
