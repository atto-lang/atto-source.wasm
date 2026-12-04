; Reduced-width model of guarded signed remainder vs quotient reconstruction.
; Width 8 is exhaustive via bit-vector reasoning, not a full i64 proof.
(set-logic QF_BV)
(set-option :timeout 10000)
(declare-const k (_ BitVec 8))
(declare-const n (_ BitVec 8))
(define-fun zero () (_ BitVec 8) #x00)
(define-fun q () (_ BitVec 8) (bvsdiv k n))
(define-fun r () (_ BitVec 8) (bvsrem k n))
(define-fun p () (_ BitVec 16) (bvmul ((_ sign_extend 8) q) ((_ sign_extend 8) n)))
(assert (and (bvsge k zero) (bvsgt n zero)))
; Product is nonnegative and never exceeds the key in widened arithmetic.
(push) (assert (bvslt p #x0000)) (check-sat) (pop)
(push) (assert (bvsgt p ((_ sign_extend 8) k))) (check-sat) (pop)
; Remainder is nonnegative and smaller than the divisor.
(push) (assert (bvslt r zero)) (check-sat) (pop)
(push) (assert (bvsge r n)) (check-sat) (pop)
; No wrapping can change the reconstructed remainder.
(push) (assert (distinct (bvsub ((_ sign_extend 8) k) p) ((_ sign_extend 8) r))) (check-sat) (pop)
; Divisibility agrees between the two expressions.
(push) (assert (distinct (= r zero) (= (bvsub ((_ sign_extend 8) k) p) #x0000))) (check-sat) (pop)
; Nonvacuity: divisible and nondivisible maximum key.
(push) (assert (and (= k #x7f) (= n #x01) (= r zero))) (check-sat) (pop)
(push) (assert (and (= k #x7f) (= n #x02) (= r #x01))) (check-sat) (pop)
