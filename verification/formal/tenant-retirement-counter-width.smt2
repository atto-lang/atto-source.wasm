; Model: serialized u64 ownership counters, widened total, trusted completions.
(set-logic QF_BV)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun max () (_ BitVec 64) #xffffffffffffffff)
(define-fun inc ((n (_ BitVec 64))) (_ BitVec 64) (ite (= n max) n (bvadd n one)))
(define-fun dec ((n (_ BitVec 64))) (_ BitVec 64) (ite (= n zero) n (bvsub n one)))
(define-fun total ((a (_ BitVec 64)) (b (_ BitVec 64)) (c (_ BitVec 64))) (_ BitVec 66)
  (bvadd (bvadd ((_ zero_extend 2) a) ((_ zero_extend 2) b)) ((_ zero_extend 2) c)))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
; Guarded increment is exact and rejects exhaustion.
(push) (assert (distinct a max)) (assert (not (bvugt (inc a) a))) (check-sat) (pop)
(push) (assert (= a max)) (assert (distinct (inc a) a)) (check-sat) (pop)
; Guarded completion is exact and rejects zero.
(push) (assert (distinct a zero)) (assert (not (bvult (dec a) a))) (check-sat) (pop)
(push) (assert (= a zero)) (assert (distinct (dec a) a)) (check-sat) (pop)
; A widened aggregate cannot report zero while an obligation remains.
(push) (assert (= (total a b c) (_ bv0 66))) (assert (or (distinct a zero) (distinct b zero) (distinct c zero))) (check-sat) (pop)
; One successful completion decreases the widened rank exactly once.
(push) (assert (distinct a zero)) (assert (distinct (total (dec a) b c) (bvsub (total a b c) (_ bv1 66)))) (check-sat) (pop)
; One successful admission increases the widened aggregate exactly once.
(push) (assert (distinct a max)) (assert (distinct (total (inc a) b c) (bvadd (total a b c) (_ bv1 66)))) (check-sat) (pop)
; Mutation witnesses: unchecked overflow, underflow, truncated aggregate.
(push) (assert (= a max)) (assert (= (bvadd a one) zero)) (check-sat) (pop)
(push) (assert (= a zero)) (assert (= (bvsub a one) max)) (check-sat) (pop)
(push) (assert (= (bvadd (bvadd a b) c) zero)) (assert (distinct (total a b c) (_ bv0 66))) (check-sat) (pop)
