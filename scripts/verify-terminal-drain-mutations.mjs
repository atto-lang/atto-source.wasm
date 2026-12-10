// Compile real C mutations to Wasm; compilation failures are not mutation kills.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

const source = readFileSync(new URL('../runtime/actor_terminal_drain.c', import.meta.url), 'utf8');
const table = [[1,-1,-1,-1,-1,-1],[-1,2,5,-1,-1,-1],[-1,-1,-1,3,-1,-1],[-1,-1,-1,-1,4,5],[-1,-1,-1,-1,-1,-1],[-1,-1,-1,-1,-1,-1]];
const domain = [0,1,2,3,4,5,6,7,255,65535,0x80000000,0xffffffff];
const mutations = [
  ['skip-fence', 'if (event == 0) return 1;', 'if (event == 0) return 2;'],
  ['skip-worker-exit', 'if (event == 1) return 2;', 'if (event == 1) return 3;'],
  ['skip-cleanup', 'if (event == 3) return 3;', 'if (event == 3) return 4;'],
  ['deny-confirmed-refund', 'if (event == 4) return 4;', 'if (event == 4) return 5;'],
  ['refund-uncertain-exit', 'if (event == 2) return 5;', 'if (event == 2) return 4;'],
  ['refund-uncertain-cleanup', 'if (event == 5) return 5;', 'if (event == 5) return 4;'],
  ['reopen-terminal', 'default: break;', 'case 4: if (event == 0) return 1; break; default: break;'],
  ['premature-refundable', 'return phase == 4;', 'return phase == 3 || phase == 4;'],
  ['accept-invalid', 'return -1;', 'return 0;'],
];
const temp = mkdtempSync(join(tmpdir(), 'atto-drain-mutants-'));
async function evaluate(name, text) {
  const c = join(temp, name + '.c'), wasm = join(temp, name + '.wasm');
  writeFileSync(c, text, {flag:'wx'});
  execFileSync('clang', ['--target=wasm32-unknown-unknown','-std=c17','-Wall','-Wextra','-Werror','-O2','-nostdlib','-Wl,--no-entry','-Wl,--export=actor_terminal_drain_step','-Wl,--export=actor_terminal_drain_refundable',c,'-o',wasm], {stdio:'inherit'});
  const module = await WebAssembly.compile(readFileSync(wasm));
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const {actor_terminal_drain_step:step, actor_terminal_drain_refundable:refundable} = (await WebAssembly.instantiate(module)).exports;
  let checks = 0, disagreements = 0, witness = null;
  function compare(actual, expected, phase, event) {
    checks++;
    if (actual !== expected) {
      disagreements++;
      witness ??= {phase,event,actual,expected};
    }
  }
  for (const phase of domain) {
    compare(refundable(phase), Number(phase === 4), phase, 'refund');
    for (const event of domain) compare(step(phase,event), table[phase]?.[event] ?? -1, phase, event);
  }
  return {name,checks,disagreements,witness};
}
try {
  const baseline = await evaluate('baseline', source);
  assert.equal(baseline.disagreements, 0, JSON.stringify(baseline));
  console.log(JSON.stringify(baseline));
  for (const [name, before, after] of mutations) {
    assert.equal(source.split(before).length, 2, 'mutation target missing or ambiguous: ' + name);
    const result = await evaluate(name, source.replace(before, after));
    assert.ok(result.disagreements > 0, 'surviving mutation: ' + name);
    console.log(JSON.stringify(result));
  }
  console.log(`PASS WASM_TERMINAL_DRAIN_MUTATIONS compiled=${mutations.length+1} mutants=${mutations.length} checks=${baseline.checks*(mutations.length+1)}`);
} finally {
  rmSync(temp, {recursive:true, force:true});
}
