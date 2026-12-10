"""Execute the public, freestanding Wasm allocator under Wasmtime.
No private repository dependencies, native artifact deserialization or guest lowering.
"""
import sys
from pathlib import Path
import wasmtime

MASK64 = (1 << 64) - 1
def signed64(value):
    value &= MASK64
    return value if value < (1 << 63) else value - (1 << 64)

def run(module_path, fixture_path):
    engine = wasmtime.Engine()
    module = wasmtime.Module.from_file(engine, module_path)
    assert not module.imports
    store = wasmtime.Store(engine)
    exports = wasmtime.Instance(store, module, []).exports(store)
    memory = exports["memory"]
    initial_bytes = memory.data_len(store)
    assert initial_bytes == 131072
    def call(name, *args):
        return exports[name](store, *args)
    def usage():
        return tuple(call("usage", i) for i in range(4))
    def bit(value):
        return "1" if value else "0"
    assert call("allocate", 0) == 0
    assert call("trim_one") == 0
    assert call("read_slot", 1, 1, 0) == 0
    assert call("read_value") == 0
    assert call("reset", 7, 1) == 0
    assert call("reset", 72, 65) == 0
    arena = 0
    receipts = []
    profiles = operations = 0
    for line in Path(fixture_path).read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        fields = line.split()
        op = fields[0]
        if op == "arena":
            assert usage() == (0, 0, 0, 0)
            previous = arena
            arena = call("reset", int(fields[1]), int(fields[2]))
            assert arena > previous
            profiles += 1
            receipts.clear()
            continue
        if op == "alloc":
            assert int(fields[1]) == len(receipts)
            receipt = call("allocate", int(fields[2]))
            receipts.append(receipt)
            actual = bit(receipt)
        elif op == "trim":
            actual = str(call("trim_one"))
        elif op == "foreign":
            actual = bit(call("close_receipt", signed64(arena + 1), 0x100000001))
        else:
            idx = int(fields[1])
            receipt = receipts[idx] if 0 <= idx < len(receipts) else 0
            if op == "close":
                actual = bit(call("close_receipt", arena, receipt))
            elif op == "write":
                actual = bit(call("write_slot", arena, receipt, int(fields[2]),
                                  signed64(int(fields[3]))))
            elif op == "read":
                ok = call("read_slot", arena, receipt, int(fields[2]))
                actual = str(call("read_value") & MASK64) if ok else "-"
                if not ok:
                    assert call("read_value") == 0
            else:
                raise AssertionError(op)
        assert actual == fields[-5], (line, actual)
        assert usage() == tuple(map(int, fields[-4:])), line
        assert call("audit") == 1, line
        assert memory.data_len(store) == initial_bytes
        operations += 1
    assert (profiles, operations) == (5, 10421)
    assert usage() == (0, 0, 0, 0)
    old_arena = call("reset", 72, 1)
    old = call("allocate", 1)
    assert old != 0
    assert call("reset", 72, 1) == 0
    # Wasmtime exposes signed i64; verify the unsigned payload contract.
    for value in (0, 1, (1 << 63) - 1, 1 << 63, MASK64):
        assert call("write_slot", old_arena, old, 0, signed64(value)) == 1
        assert call("read_slot", old_arena, old, 0) == 1
        assert call("read_value") & MASK64 == value
    assert call("close_receipt", old_arena, old) == 1
    assert call("trim_one") == 64
    arena = call("reset", 72, 1)
    now = call("allocate", 1)
    assert now == old and arena != old_arena
    assert call("read_slot", arena, now, 0) == 1
    assert call("read_value") == 0
    assert call("write_slot", arena, now, 0, -1) == 1
    assert call("read_slot", arena, now, 0) == 1
    assert call("read_value") == -1
    assert call("read_slot", old_arena, old, 0) == 0
    assert call("read_value") == 0
    assert call("write_slot", old_arena, old, 0, 7) == 0
    assert call("close_receipt", old_arena, old) == 0
    assert call("close_receipt", arena, now) == 1
    assert call("trim_one") == 64
    assert call("audit") == 1
    assert usage() == (0, 0, 0, 0)
    assert memory.data_len(store) == initial_bytes
    print(f"STABLE_WASMTIME_REPLAY_PASS profiles={profiles} operations={operations} imports=0 memory_bytes={initial_bytes} u64=5 incarnation=pass")

if __name__ == "__main__":
    assert len(sys.argv) == 3
    run(sys.argv[1], sys.argv[2])
