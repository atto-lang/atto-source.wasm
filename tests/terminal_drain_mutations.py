"""Compile intentionally defective reducers in a temporary directory.
No production source mutation; tests the sensitivity of the parity oracle.
"""
import ctypes
import itertools
import json
import subprocess
import tempfile
from pathlib import Path
from terminal_drain_native_wasm_parity import SOURCE, EDGES, NODE

MUTATIONS = [
    ('omit-start', 'if (event == 0) return 1;', 'if (event == 0) return -1;'),
    ('wrong-quarantine', 'if (event == 2) return 5;', 'if (event == 2) return 4;'),
    ('premature-confirm', 'if (event == 3) return 3;', 'if (event == 3) return 4;'),
    ('omit-confirm', 'if (event == 4) return 4;', 'if (event == 4) return -1;'),
    ('accept-terminal', 'default: break;', 'case 4: if (event == 0) return 4; break; default: break;'),
    ('accept-invalid', 'return -1;', 'return 0;'),
    ('refund-quarantine', 'return phase == 4;', 'return phase == 4 || phase == 5;'),
    ('omit-refund', 'return phase == 4;', 'return 0;'),
]


def main():
    cases = list(itertools.product([*range(9), 127, 255, 2**31-1, 2**31, 2**32-1], repeat=2))
    expected = [[EDGES.get((p,e), -1), int(p == 4)] for p,e in cases]
    original = SOURCE.read_text()
    common = ['clang','-std=c17','-Wall','-Wextra','-Werror','-O2']
    with tempfile.TemporaryDirectory(prefix='atto-reducer-mutants-') as directory:
        root = Path(directory)
        for name, old, new in [('baseline', '', '')] + MUTATIONS:
            if old:
                assert original.count(old) == 1, name
            # Keep the unused parameter warning enabled for the omit-refund mutant.
            if name == 'omit-refund':
                new = '(void)phase; return 0;'
            src = root / (name + '.c')
            src.write_text(original.replace(old, new, 1) if old else original)
            native, wasm = root / (name + '.so'), root / (name + '.wasm')
            subprocess.run([*common,'-shared','-fPIC',str(src),'-o',str(native)],check=True,timeout=30)
            subprocess.run([*common,'--target=wasm32-unknown-unknown','-nostdlib','-Wl,--no-entry',
                            '-Wl,--export=actor_terminal_drain_step','-Wl,--export=actor_terminal_drain_refundable',
                            str(src),'-o',str(wasm)],check=True,timeout=30)
            lib = ctypes.CDLL(str(native))
            step, refund = lib.actor_terminal_drain_step, lib.actor_terminal_drain_refundable
            step.argtypes, refund.argtypes = [ctypes.c_uint32]*2, [ctypes.c_uint32]
            step.restype = refund.restype = ctypes.c_int32
            native_values = [[step(p,e),refund(p)] for p,e in cases]
            result = subprocess.run(['node','-e',NODE,str(wasm)],input=json.dumps(cases),text=True,
                                    capture_output=True,check=True,timeout=30)
            assert not result.stderr
            wasm_values = json.loads(result.stdout)
            assert len(native_values) == len(wasm_values) == len(expected)
            assert native_values == wasm_values, name
            witnesses = [pair for pair, got, want in zip(cases,native_values,expected) if got != want]
            assert bool(witnesses) == (name != 'baseline'), name
            print(name, 'witnesses', len(witnesses), 'first', witnesses[:1])
    print(f'PASS REDUCER_MUTATION cases={len(cases)} builds={2*(len(MUTATIONS)+1)} mutants={len(MUTATIONS)} comparisons={len(cases)*4*(len(MUTATIONS)+1)}')


if __name__ == '__main__':
    main()
