; Synthetic guest guard refinement; not compiler lowering proof.
(set-logic QF_BV)
(set-option :timeout 10000)
(declare-const k (_ BitVec 64))
(declare-const n (_ BitVec 64))
(define-fun z () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun cap () (_ BitVec 64) #x0000000000010000)
(define-fun valid () Bool (and (bvsge k z) (bvsge n one) (bvsle n cap)))
(define-fun invalid () Bool (or (bvslt k z) (bvslt n one) (bvsgt n cap)))
(define-fun safe () (_ BitVec 64) (ite (bvsgt n z) n one))
; Guest control-flow admission is exactly the policy admission.
(push) (assert (distinct valid (not invalid))) (check-sat) (pop)
; No executed remainder on a zero divisor; rejected cases return false.
(push) (assert (and (not invalid) (= n z))) (check-sat) (pop)
; No signed minimum/-1 operand pair reaches the admitted instruction.
(push) (assert (and (not invalid) (= k #x8000000000000000) (= n #xffffffffffffffff))) (check-sat) (pop)
; Conditional divisor substitution never changes an admitted operand.
(push) (assert (and (not invalid) (distinct safe n))) (check-sat) (pop)
; Boundary witness: admitted maximum divisor, zero key.
(push) (assert (and (not invalid) (= k z) (= n cap))) (check-sat) (pop)
; The adjacent invalid divisor is reachable as a rejected input.
(push) (assert (and invalid (= k z) (= n (bvadd cap one)))) (check-sat) (pop)
; Rejected zero divisor control.
(push) (assert (and invalid (= k z) (= n z))) (check-sat) (pop)
