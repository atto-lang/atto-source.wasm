"""Compile the same C reducer for native and Wasm; compare to independent table.
Not an Atto guest compiler or physical shutdown proof.
"""
import ctypes
import itertools
import json
import random
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'runtime/actor_terminal_drain.c'
EDGES = {(0, 0): 1, (1, 1): 2, (1, 2): 5, (2, 3): 3,
         (3, 4): 4, (3, 5): 5}
NODE = '''
const fs = require('node:fs');
(async () => {
  const {instance} = await WebAssembly.instantiate(fs.readFileSync(process.argv[1]));
  const {actor_terminal_drain_step: step, actor_terminal_drain_refundable: refund} = instance.exports;
  const inputs = JSON.parse(fs.readFileSync(0, 'utf8'));
  console.log(JSON.stringify(inputs.map(([p,e]) => [step(p,e),refund(p)])));
})().catch(e => { console.error(e); process.exitCode = 1; });
'''


def main():
    bounds = [*range(9), 127, 255, 2**31-1, 2**31, 2**32-1]
    rng = random.Random(0xA770)
    cases = list(itertools.product(bounds, repeat=2))
    cases += [(rng.getrandbits(32), rng.getrandbits(32)) for _ in range(4096)]
    expected = [[EDGES.get((p,e), -1), int(p == 4)] for p,e in cases]
    with tempfile.TemporaryDirectory(prefix='atto-reducer-parity-') as tmp:
        native = Path(tmp) / 'reducer.so'
        wasm = Path(tmp) / 'reducer.wasm'
        common = ['clang','-std=c17','-Wall','-Wextra','-Werror','-O2']
        subprocess.run([*common,'-shared','-fPIC',str(SOURCE),'-o',str(native)], check=True, timeout=30)
        subprocess.run([*common,'--target=wasm32-unknown-unknown','-nostdlib','-Wl,--no-entry',
                        '-Wl,--export=actor_terminal_drain_step','-Wl,--export=actor_terminal_drain_refundable',
                        str(SOURCE),'-o',str(wasm)], check=True, timeout=30)
        lib = ctypes.CDLL(str(native))
        step, refund = lib.actor_terminal_drain_step, lib.actor_terminal_drain_refundable
        step.argtypes, refund.argtypes = [ctypes.c_uint32]*2, [ctypes.c_uint32]
        step.restype = refund.restype = ctypes.c_int32
        local = [[step(p,e),refund(p)] for p,e in cases]
        result = subprocess.run(['node','-e',NODE,str(wasm)], input=json.dumps(cases), text=True,
                                capture_output=True, check=True, timeout=30)
        assert not result.stderr, result.stderr
        guest = json.loads(result.stdout)
        assert len(local) == len(guest) == len(expected)
        for pair,want,a,b in zip(cases,expected,local,guest):
            assert a == b == want, (pair,want,a,b)
        assert {tuple(pair) for pair,v in zip(cases,expected) if v[0] != -1} == set(EDGES)
        assert sum(v[1] for v in expected) > 0
        # Controls demonstrate that a wrong transition or refund bit is observable.
        controls = [(0,0,[2,0]), (4,0,[-1,0]), (5,0,[-1,1])]
        for p,e,wrong in controls:
            assert expected[cases.index((p,e))] != wrong
        print(f'PASS REDUCER_NATIVE_WASM cases={len(cases)} comparisons={len(cases)*4} controls={len(controls)}')


if __name__ == '__main__':
    main()
