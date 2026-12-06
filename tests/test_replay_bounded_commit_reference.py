"""Executable reference only: not Atto compiler, runtime, or allocator evidence."""
import itertools
import unittest


class Ring:
    """Owner-exclusive reference; commit must be non-failing and non-suspending."""

    def __init__(self, cap, history, ack, sent):
        self.cap = cap
        self.slots = bytearray(cap)
        self.produced = len(history)
        self.floor = max(0, self.produced - cap)
        self.ack, self.sent = ack, sent
        for i in range(self.floor, self.produced):
            self.slots[i % cap] = history[i]

    def snapshot(self):
        return (bytes(self.slots), self.floor, self.ack, self.sent, self.produced)

    def retained(self):
        return bytes(self.slots[i % self.cap] for i in range(self.floor, self.produced))

    def append(self, payload, *, stop_at=None, late_cancel=False):
        n = len(payload)
        if not 1 <= n <= min(65536, self.cap - (self.produced - self.ack)):
            return "rejected", None
        if self.produced > 2147483647 - n or any(not 0 <= b <= 255 for b in payload):
            return "rejected", None
        # Inject reservation failure at 0, failure/cancellation after k staged
        # bytes at k, and cancellation immediately before publication at n.
        if stop_at == 0:
            return "uncommitted", None
        scratch = bytearray(n)
        for i, b in enumerate(payload):
            scratch[i] = b
            if stop_at == i + 1:
                return "uncommitted", None
        # Reference linearization region: no cancellation checks or allocation
        # failures are modeled here. Python itself does not guarantee this.
        start = self.produced % self.cap
        for i, b in enumerate(scratch):
            slot = start + i
            if slot >= self.cap:
                slot -= self.cap
            self.slots[slot] = b
        self.produced += n
        self.floor = max(self.floor, self.produced - self.cap)
        # A cancellation arriving after publication cannot erase the receipt.
        return "committed", self.produced


class BoundedCommitReference(unittest.TestCase):
    def test_exhaustive_small_states_and_fault_points(self):
        admitted = denied = faults = late = 0
        for cap in range(1, 5):
            for p in range(9):
                history = bytes((i * 73 + 19) % 256 for i in range(p))
                floor = max(0, p - cap)
                for ack in range(floor, p + 1):
                    for sent in range(ack, p + 1):
                        for n in range(cap + 2):
                            for payload in itertools.product((0, 255), repeat=n):
                                ring = Ring(cap, history, ack, sent)
                                before = ring.snapshot()
                                if not 1 <= n <= cap - (p - ack):
                                    self.assertEqual(ring.append(payload), ("rejected", None))
                                    self.assertEqual(ring.snapshot(), before)
                                    denied += 1
                                    continue
                                for k in range(n + 1):
                                    self.assertEqual(ring.append(payload, stop_at=k), ("uncommitted", None))
                                    self.assertEqual(ring.snapshot(), before)
                                    faults += 1
                                expected = (history + bytes(payload))[-cap:]
                                self.assertEqual(ring.append(payload), ("committed", p + n))
                                self.assertEqual(ring.retained(), expected)
                                self.assertEqual((ring.floor, ring.ack, ring.sent), (max(floor, p+n-cap), ack, sent))
                                admitted += 1
                                other = Ring(cap, history, ack, sent)
                                self.assertEqual(other.append(payload, late_cancel=True), ("committed", p+n))
                                self.assertEqual(other.snapshot(), ring.snapshot())
                                late += 1
        self.assertTrue(all(x > 0 for x in (admitted, denied, faults, late)))
        print(f"REFERENCE_ONLY admitted={admitted} denied={denied} faults={faults} late_cancel={late}")

    def test_invalid_trailing_byte_does_not_publish(self):
        ring = Ring(4, b"abcd", 4, 4)
        before = ring.snapshot()
        for payload in ((1, -1), (1, 256)):
            self.assertEqual(ring.append(payload), ("rejected", None))
            self.assertEqual(ring.snapshot(), before)


if __name__ == "__main__":
    unittest.main()
