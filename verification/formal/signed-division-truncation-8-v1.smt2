; Exhaustive reduced-width model of signed truncating division, widened to
; 16 bits for exact reconstruction. Not a 64-bit compiler lowering proof.
(set-logic QF_BV)
(declare-const a (_ BitVec 8))
(declare-const b (_ BitVec 8))
(define-fun safe () Bool (and (distinct b #x00) (not (and (= a #x80) (= b #xff)))))
(define-fun q () (_ BitVec 8) (bvsdiv a b))
(define-fun r () (_ BitVec 8) (bvsrem a b))
(define-fun wide ((v (_ BitVec 8))) (_ BitVec 16) ((_ sign_extend 8) v))
(define-fun mag ((v (_ BitVec 16))) (_ BitVec 16) (ite (bvslt v #x0000) (bvneg v) v))
; Quotient/remainder reconstruction in widened arithmetic.
(push) (assert safe) (assert (distinct (wide a) (bvadd (bvmul (wide q) (wide b)) (wide r)))) (check-sat) (pop)
; Absolute remainder strictly smaller than the divisor.
(push) (assert safe) (assert (not (bvult (mag (wide r)) (mag (wide b))))) (check-sat) (pop)
; Nonzero remainder has dividend sign.
(push) (assert safe) (assert (distinct r #x00)) (assert (distinct (bvslt r #x00) (bvslt a #x00))) (check-sat) (pop)
; Nonzero quotient has XOR sign.
(push) (assert safe) (assert (distinct q #x00)) (assert (distinct (bvslt q #x00) (xor (bvslt a #x00) (bvslt b #x00)))) (check-sat) (pop)
; Unsigned magnitude quotient agrees with truncation toward zero.
(push) (assert safe) (assert (distinct (mag (wide q)) (bvudiv (mag (wide a)) (mag (wide b))))) (check-sat) (pop)
; Reachability controls for negative remainder and positive/negative quotient.
(push) (assert safe) (assert (bvslt r #x00)) (check-sat) (pop)
(push) (assert safe) (assert (bvslt q #x00)) (check-sat) (pop)
(push) (assert safe) (assert (bvsgt q #x00)) (check-sat) (pop)
; The overflow case is excluded; without the guard widened reconstruction fails.
(push) (assert (= a #x80)) (assert (= b #xff)) (assert (distinct (wide a) (bvadd (bvmul (wide q) (wide b)) (wide r)))) (check-sat) (pop)
