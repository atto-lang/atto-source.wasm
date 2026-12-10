; Induction over arbitrary-length serialized drain histories (abstract reducer).
; Rejected events stutter; mask records only accepted events. This is not a
; proof of C code generation, authenticated receipts or physical worker exit.
(set-logic QF_BV)
(declare-const p (_ BitVec 32))
(declare-const e (_ BitVec 32))
(declare-const m (_ BitVec 6))
(define-fun edge ((s (_ BitVec 32)) (v (_ BitVec 32))) (_ BitVec 32)
  (ite (and (= s (_ bv0 32)) (= v (_ bv0 32))) (_ bv1 32)
  (ite (and (= s (_ bv1 32)) (= v (_ bv1 32))) (_ bv2 32)
  (ite (and (= s (_ bv1 32)) (= v (_ bv2 32))) (_ bv5 32)
  (ite (and (= s (_ bv2 32)) (= v (_ bv3 32))) (_ bv3 32)
  (ite (and (= s (_ bv3 32)) (= v (_ bv4 32))) (_ bv4 32)
  (ite (and (= s (_ bv3 32)) (= v (_ bv5 32))) (_ bv5 32) #xffffffff)))))))
(define-fun valid ((s (_ BitVec 32)) (h (_ BitVec 6))) Bool
  (or (and (= s (_ bv0 32)) (= h (_ bv0 6)))
      (and (= s (_ bv1 32)) (= h (_ bv1 6)))
      (and (= s (_ bv2 32)) (= h (_ bv3 6)))
      (and (= s (_ bv3 32)) (= h (_ bv11 6)))
      (and (= s (_ bv4 32)) (= h (_ bv27 6)))
      (and (= s (_ bv5 32)) (or (= h (_ bv5 6)) (= h (_ bv43 6))))))
(define-fun n () (_ BitVec 32) (edge p e))
(define-fun ok () Bool (distinct n #xffffffff))
(define-fun np () (_ BitVec 32) (ite ok n p))
(define-fun bit () (_ BitVec 6) (bvshl (_ bv1 6) ((_ extract 5 0) e)))
(define-fun nm () (_ BitVec 6) (ite ok (bvor m bit) m))
; Base case.
(push) (assert (not (valid (_ bv0 32) (_ bv0 6)))) (check-sat) (pop)
(assert (valid p m))
; Inductive closure over all 2^32 event encodings.
(push) (assert (not (valid np nm))) (check-sat) (pop)
; Refund iff all four success milestones have been accepted.
(push) (assert (distinct (= np (_ bv4 32)) (= nm (_ bv27 6)))) (check-sat) (pop)
; Failure milestones are incompatible with refund.
(push) (assert (= np (_ bv4 32))) (assert (distinct (bvand nm (_ bv36 6)) (_ bv0 6))) (check-sat) (pop)
; Terminal states absorb every later event without changing history.
(push) (assert (or (= p (_ bv4 32)) (= p (_ bv5 32)))) (assert (or (distinct p np) (distinct m nm) ok)) (check-sat) (pop)
; No repeated accepted milestone; progress is strictly increasing.
(push) (assert ok) (assert (or (distinct (bvand m bit) (_ bv0 6)) (not (bvult p np)))) (check-sat) (pop)
; Invalid encoded events cannot change phase or history.
(push) (assert (bvugt e (_ bv5 32))) (assert (or ok (distinct p np) (distinct m nm))) (check-sat) (pop)
; Negative control: skipping cancellation acceptance violates the invariant.
(push) (assert (= p (_ bv1 32))) (assert (= e (_ bv4 32))) (assert (not (valid (_ bv4 32) (bvor m bit)))) (check-sat) (pop)
; Negative control: recording rejected events creates an invalid history.
(push) (assert (= p (_ bv0 32))) (assert (= e (_ bv3 32))) (assert (not ok)) (assert (not (valid p (bvor m bit)))) (check-sat) (pop)
; Negative control: reopening quarantine violates the terminal invariant.
(push) (assert (= p (_ bv5 32))) (assert (= e (_ bv0 32))) (assert (not (valid (_ bv1 32) (bvor m bit)))) (check-sat) (pop)
; Nonvacuity: valid final success and both quarantine histories exist.
(push) (assert (= p (_ bv4 32))) (assert (= m (_ bv27 6))) (check-sat) (pop)
(push) (assert (= p (_ bv5 32))) (assert (= m (_ bv5 6))) (check-sat) (pop)
(push) (assert (= p (_ bv5 32))) (assert (= m (_ bv43 6))) (check-sat) (pop)
