import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Explicit qualification artifacts are never silently replaced. In the ordinary
// node --test suite, compile the current production source in a private temp dir.
// A missing compiler, invalid artifact or compilation failure is a hard failure.
export async function loadTerminalDrainModule(path = process.argv[2]) {
  if (path !== undefined) return WebAssembly.compile(readFileSync(path));
  const source = fileURLToPath(new URL('../../runtime/actor_terminal_drain.c', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'atto-terminal-drain-'));
  try {
    const output = join(dir, 'drain.wasm');
    execFileSync('clang', ['--target=wasm32-unknown-unknown', '-std=c17', '-Wall', '-Wextra', '-Werror', '-O2', '-nostdlib', '-Wl,--no-entry', '-Wl,--export=actor_terminal_drain_step', '-Wl,--export=actor_terminal_drain_refundable', source, '-o', output], { timeout: 30000 });
    return await WebAssembly.compile(readFileSync(output));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
