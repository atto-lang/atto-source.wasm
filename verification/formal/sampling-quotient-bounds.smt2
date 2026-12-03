; Integer arithmetic abstraction of nonnegative guarded sampling.
; P is an abstract quotient product. The Euclidean decomposition and
; remainder bound are assumptions, not a proof of compiler lowering.
(set-logic QF_LIA)
(declare-const k Int)
(declare-const n Int)
(declare-const p Int)
(declare-const r Int)
(define-fun max64 () Int 9223372036854775807)
(assert (and (<= 0 k) (<= k max64) (<= 1 n) (<= n 65536)))
(assert (and (<= 0 r) (< r n) (<= 0 p) (= k (+ p r))))
; Quotient product fits signed i64.
(push) (assert (> p max64)) (check-sat) (pop)
; Subtraction cannot underflow.
(push) (assert (< (- k p) 0)) (check-sat) (pop)
; Subtraction cannot overflow.
(push) (assert (> (- k p) max64)) (check-sat) (pop)
; Subtraction equals Euclidean remainder.
(push) (assert (distinct (- k p) r)) (check-sat) (pop)
; Divisibility decision is equivalent.
(push) (assert (distinct (= (- k p) 0) (= r 0))) (check-sat) (pop)
; The resulting remainder is smaller than divisor.
(push) (assert (>= (- k p) n)) (check-sat) (pop)
; Nonvacuity: maximum key divisible by one.
(push) (assert (and (= k max64) (= n 1) (= p max64) (= r 0))) (check-sat) (pop)
; Nonvacuity: max key not divisible by 65536.
(push) (assert (and (= k max64) (= n 65536) (= r 65535))) (check-sat) (pop)
