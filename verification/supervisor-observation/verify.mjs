// Run against the C-compiled Wasm host reference, not an Atto guest.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { instance } = await WebAssembly.instantiate(readFileSync(process.argv[2]));
const { admit } = instance.exports;
const expected = [1n, 2n, 3n, 4n];
const variants = [expected, ...expected.map((_, i) => expected.map((v, j) => i === j ? 5n : v))];
const max = (1n << 64n) - 1n;
const shared = [0n, 1n, 2n, (1n << 63n) - 1n, 1n << 63n, max];
const extended = [0n, 1n, 2n, (1n << 53n) - 1n, 1n << 53n, (1n << 53n) + 1n, ...shared.slice(3)];
function run(seq) {
    let cases = 0, accepted = 0;
    for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++)
        for (const auth of [0, 1]) for (let v = 0; v < variants.length; v++)
            for (let i = 0; i < seq.length; i++) for (let j = 0; j < seq.length; j++) {
                const edge = (a === 1 && b >= 2) || (a === 2 && b >= 3);
                const want = auth === 1 && v === 0 && j > i && edge;
                const got = admit(auth, ...expected, ...variants[v], a, b, seq[i], seq[j]);
                assert.equal(got, Number(want));
                cases++; accepted += got;
            }
    return {cases, accepted};
}
for (let i = 0; i < 4; i++) {
    const nil = expected.map((v, j) => i === j ? 0n : v);
    assert.equal(admit(1, ...nil, ...nil, 1, 3, 0n, 1n), 0);
}
assert.equal(admit(2, ...expected, ...expected, 1, 3, 0n, 1n), 0);
const a = run(shared), b = run(extended);
assert.deepEqual(a, {cases: 9000, accepted: 75});
assert.deepEqual(b, {cases: 20250, accepted: 180});
console.log(JSON.stringify({shared: a, extended: b, invalidControls: 5}));
