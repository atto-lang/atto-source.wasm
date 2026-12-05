; Mathematical obligations for exact signed-i64 equality and selector scan.
(set-logic QF_BV)
(declare-const k (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const fallback (_ BitVec 64))
(declare-const seen Bool)
(declare-const n (_ BitVec 32))
(declare-const i (_ BitVec 32))
(define-fun valid () Bool (and (bvsge n (_ bv1 32)) (bvsle n (_ bv64 32))))
; Equality of both halves is equivalent to full-width equality.
(push) (assert (distinct (= k a) (and (= ((_ extract 31 0) k) ((_ extract 31 0) a)) (= ((_ extract 63 32) k) ((_ extract 63 32) a))))) (check-sat) (pop)
; Adjacent swap preserves membership, for arbitrary prior prefix.
(push) (assert (distinct (or seen (= k a) (= k b)) (or seen (= k b) (= k a)))) (check-sat) (pop)
; Early return on a match agrees with scanning the next value too.
(push) (assert (distinct (ite (or seen (= k a)) k (ite (= k b) k fallback)) (ite (or seen (= k a) (= k b)) k fallback))) (check-sat) (pop)
; At each valid iteration the slot is within fixed storage.
(push) (assert valid) (assert (bvsge i (_ bv0 32))) (assert (bvslt i n)) (assert (bvuge i (_ bv64 32))) (check-sat) (pop)
; Increment cannot wrap or exceed the length.
(push) (assert valid) (assert (bvsge i (_ bv0 32))) (assert (bvslt i n)) (assert (or (bvsle (bvadd i (_ bv1 32)) i) (bvsgt (bvadd i (_ bv1 32)) n))) (check-sat) (pop)
; Valid count excludes zero and 65.
(push) (assert valid) (assert (or (= n (_ bv0 32)) (= n (_ bv65 32)))) (check-sat) (pop)
; Counterexample to a low-32-bit-only comparison.
(push) (assert (distinct k a)) (assert (= ((_ extract 31 0) k) ((_ extract 31 0) a))) (check-sat) (pop)
; Both extreme lengths are feasible.
(push) (assert valid) (assert (= n (_ bv1 32))) (check-sat) (pop)
(push) (assert valid) (assert (= n (_ bv64 32))) (check-sat) (pop)
