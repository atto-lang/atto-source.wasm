; Abstract checked signed i64 division status. No lowering certification.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const d (_ BitVec 64))
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun min () (_ BitVec 64) #x8000000000000000)
(define-fun negone () (_ BitVec 64) #xffffffffffffffff)
; Abstract local statuses, NOT language ABI IDs: 0 OK, 1 zero, 2 overflow.
(define-fun fault ((x (_ BitVec 64)) (y (_ BitVec 64))) (_ BitVec 2)
  (ite (= y zero) #b01 (ite (and (= x min) (= y negone)) #b10 #b00)))
(define-fun safe ((x (_ BitVec 64)) (y (_ BitVec 64))) Bool
  (and (distinct y zero) (not (and (= x min) (= y negone)))))
(define-fun first () (_ BitVec 2) (fault a b))
(define-fun second () (_ BitVec 2) (fault c d))
(define-fun combined () (_ BitVec 2) (ite (= first #b00) second first))
; Six universal properties (refute counterexample).
(push) (assert (distinct (= first #b00) (safe a b))) (check-sat) (pop)
(push) (assert (distinct (= first #b01) (= b zero))) (check-sat) (pop)
(push) (assert (distinct (= first #b10) (and (= a min) (= b negone)))) (check-sat) (pop)
(push) (assert (= first #b11)) (check-sat) (pop)
(push) (assert (and (distinct first #b00) (distinct combined first))) (check-sat) (pop)
(push) (assert (distinct (= combined #b00) (and (safe a b) (safe c d)))) (check-sat) (pop)
; Four reachable controls, including distinct first/second fault order.
(push) (assert (= first #b00)) (check-sat) (pop)
(push) (assert (= first #b01)) (check-sat) (pop)
(push) (assert (= first #b10)) (check-sat) (pop)
(push) (assert (and (= first #b01) (= second #b10) (= combined #b01))) (check-sat) (pop)
