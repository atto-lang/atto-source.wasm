; Trusted host two-slot ledger accounting. Abstract sequential model.
; A reclaim acknowledgement is assumed to be truthful; physical release,
; allocator correspondence, concurrency and compiler lowering are not proved.
(set-logic QF_LIA)
(define-fun max64 () Int 18446744073709551615)
(declare-const cap Int)
(declare-const a Int)
(declare-const b Int)
(declare-const charge Int)
(declare-const slot Int)
(declare-const receipt-live Bool)
(declare-const reclaim Bool)
(define-fun used () Int (+ a b))
(define-fun valid () Bool
  (and (<= 0 cap) (<= cap max64) (<= 0 a) (<= 0 b)
       (<= used cap) (<= 1 charge) (<= charge max64)
       (or (= slot 0) (= slot 1))))
(assert valid)
(define-fun selected () Int (ite (= slot 0) a b))
(define-fun admit () Bool
  (and (not reclaim) (= selected 0) (<= charge (- cap used))))
(define-fun refund () Bool
  (and reclaim receipt-live (> selected 0)))
(define-fun a1 () Int
  (ite (= slot 0) (ite admit charge (ite refund 0 a)) a))
(define-fun b1 () Int
  (ite (= slot 1) (ite admit charge (ite refund 0 b)) b))
(define-fun used1 () Int (+ a1 b1))
; Capacity and unsigned width preserved.
(push) (assert (or (< a1 0) (< b1 0) (> used1 cap) (< used1 0))) (check-sat) (pop)
; Reservation and refund conserve charges exactly.
(push) (assert (and admit (distinct used1 (+ used charge)))) (check-sat) (pop)
(push) (assert (and refund (distinct used1 (- used selected)))) (check-sat) (pop)
; A denied operation is atomic.
(push) (assert (and (not admit) (not refund) (or (distinct a1 a) (distinct b1 b)))) (check-sat) (pop)
; Unauthenticated/stale acknowledgment cannot decrease accounting.
(push) (assert (and reclaim (not receipt-live) (< used1 used))) (check-sat) (pop)
; An empty slot cannot be refunded.
(push) (assert (and reclaim (= selected 0) refund)) (check-sat) (pop)
; SAT controls: exact capacity, no capacity, valid refund, denied receipt.
(push) (assert (and admit (= used1 max64))) (check-sat) (pop)
(push) (assert (and (not reclaim) (= selected 0) (> charge (- cap used)) (not admit))) (check-sat) (pop)
(push) (assert (and refund (< used1 used))) (check-sat) (pop)
(push) (assert (and reclaim (not receipt-live) (> selected 0) (= used1 used))) (check-sat) (pop)
