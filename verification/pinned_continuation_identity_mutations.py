"""Run isolated host gate semantic mutants against the actual identity product.
Only temporary copies are changed. Every mutant must reach the expected oracle assertion.
"""
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "src/pinned-continuation-gate.mjs"
TEST = ROOT / "tests/pinned-continuation-identity-refinement.mjs"
EXPECTED = ('WASM_PINNED_IDENTITY_PASS {"histories":248835,"steps":1244197,'
            '"accepted":382719,"denied":861478,"wrongOwner":31800,"replay":6651,'
            '"retirements":4,"blockedLoans":3,"repeatOwner":21137,"foreign":3}')
MUTANTS = [
    ("wrong_owner", "if (entry.borrowerId !== borrowerId) return false;",
     "if (false) return false;", r"trace [0-9,]+ op 6"),
    ("replay_release", "    if (!this.#valid(ticket) || !positiveId(borrowerId) ||\n        !this.#receipts.has(receipt)) return false;",
     "    if (this.#valid(ticket) && positiveId(borrowerId) && receipt && !this.#receipts.has(receipt)) return true;\n"
     "    if (!this.#valid(ticket) || !positiveId(borrowerId) ||\n        !this.#receipts.has(receipt)) return false;",
     r"trace [0-9,]+ op 5"),
    ("late_admission", "!LOANS.has(mode) || this.#terminal !== null || this.#retired ||",
     "!LOANS.has(mode) || this.#retired ||", r"trace [0-9,]+ op [012]"),
    ("retire_live_loan", "this.#receipts.size !== 0 ||\n        this.#shared !== 0 || this.#exclusive",
     "false", r"trace [0-9,]+ op 11"),
]

def require(condition, message):
    if not condition:
        raise RuntimeError(message)

def execute(source):
    with tempfile.TemporaryDirectory(prefix="atto-pinned-mutant-") as directory:
        tmp = Path(directory)
        (tmp / "src").mkdir()
        (tmp / "tests").mkdir()
        (tmp / "src" / SOURCE.name).write_text(source, encoding="utf-8")
        test = tmp / "tests" / TEST.name
        test.write_bytes(TEST.read_bytes())
        subprocess.run(["node", "--check", str(tmp / "src" / SOURCE.name)],
                       check=True, timeout=20, capture_output=True, text=True)
        return subprocess.run(["node", str(test)], timeout=60, capture_output=True, text=True)

def main():
    source = SOURCE.read_text(encoding="utf-8")
    baseline = execute(source)
    require(baseline.returncode == 0 and baseline.stdout.strip() == EXPECTED,
            f"baseline failed: {baseline.stdout}\n{baseline.stderr}")
    print(EXPECTED)
    for name, old, replacement, diagnostic in MUTANTS:
        require(source.count(old) == 1, f"ambiguous mutation anchor: {name}")
        result = execute(source.replace(old, replacement, 1))
        require(result.returncode != 0 and "AssertionError" in result.stderr and re.search(diagnostic, result.stderr),
                f"mutant did not fail intended assertion: {name}\n{result.stdout}\n{result.stderr}")
        require("WASM_PINNED_IDENTITY_PASS" not in result.stdout, f"mutant printed success: {name}")
        print(f"WASM_PINNED_MUTANT_REJECTED {name}")
    print("WASM_PINNED_MUTATION_PASS mutants=4")

if __name__ == "__main__":
    main()
