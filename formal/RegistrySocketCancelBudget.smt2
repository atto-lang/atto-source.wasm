; Abstract three-tenant, two-worker registry. Each transition is serialized.
; 0 idle, 1 active, 2 cancellation requested, 3 physically exited but unjoined.
; Actions 0 admit, 1 cancel, 2 worker exit, 3 join, 4 close.
; This proves a bounded-profile transition invariant, not Rust refinement,
; OS scheduling, liveness, receipt authentication, or physical reclamation.
(set-logic QF_LIA)
(declare-const p0 Int)
(declare-const p1 Int)
(declare-const p2 Int)
(declare-const closed Bool)
(declare-const slot Int)
(declare-const action Int)
(define-fun debt ((p Int)) Int (ite (= p 0) 0 1))
(define-fun count ((a Int) (b Int) (c Int)) Int (+ (debt a) (debt b) (debt c)))
(define-fun inv ((a Int) (b Int) (c Int)) Bool
  (and (<= 0 a) (<= a 3) (<= 0 b) (<= b 3) (<= 0 c) (<= c 3)
       (<= (count a b c) 2)))
(define-fun selected () Int (ite (= slot 0) p0 (ite (= slot 1) p1 p2)))
(define-fun admitted () Bool (and (= action 0) (not closed) (= selected 0) (< (count p0 p1 p2) 2)))
(define-fun cancelled () Bool (and (= action 1) (= selected 1)))
(define-fun exited () Bool (and (= action 2) (or (= selected 1) (= selected 2))))
(define-fun joined () Bool (and (= action 3) (= selected 3)))
(define-fun changed () Bool (or admitted cancelled exited joined))
(define-fun next-phase () Int (ite admitted 1 (ite cancelled 2 (ite exited 3 (ite joined 0 selected)))))
(define-fun n0 () Int (ite (and changed (= slot 0)) next-phase p0))
(define-fun n1 () Int (ite (and changed (= slot 1)) next-phase p1))
(define-fun n2 () Int (ite (and changed (= slot 2)) next-phase p2))
(define-fun closed2 () Bool (or closed (= action 4)))
(assert (inv p0 p1 p2))
(assert (and (<= 0 slot) (<= slot 2) (<= 0 action) (<= action 4)))
; 1: empty initial state satisfies invariant.
(push)
(assert (not (inv 0 0 0)))
(check-sat)
(pop)
; 2: invariant preserved under every transition.
(push)
(assert (not (inv n0 n1 n2)))
(check-sat)
(pop)
; 3: denied non-close transition preserves all state.
(push)
(assert (and (not changed) (distinct action 4)))
(assert (or (distinct n0 p0) (distinct n1 p1) (distinct n2 p2) (distinct closed2 closed)))
(check-sat)
(pop)
; 4: cancellation/physical exit cannot release capacity.
(push)
(assert (or cancelled exited))
(assert (distinct (count n0 n1 n2) (count p0 p1 p2)))
(check-sat)
(pop)
; 5: join releases exactly one slot, from exited-unjoined only.
(push)
(assert joined)
(assert (or (distinct selected 3) (distinct (count n0 n1 n2) (- (count p0 p1 p2) 1))))
(check-sat)
(pop)
; 6: full capacity cannot admit.
(push)
(assert (and (= (count p0 p1 p2) 2) admitted))
(check-sat)
(pop)
; 7: close is absorbing and prevents admissions.
(push)
(assert closed)
(assert (or (not closed2) admitted))
(check-sat)
(pop)
; 8: only join can decrease physical debt.
(push)
(assert (not joined))
(assert (< (count n0 n1 n2) (count p0 p1 p2)))
(check-sat)
(pop)
; Mutant witnesses: each deliberately invalid alternative has a reachable
; state pattern (admit two workers, then exit/cancel one or close).
; 9: counting only active workers admits a third while one is exited.
(push)
(assert (and (= p0 3) (= p1 1) (= p2 0) (= slot 2) (= action 0) (not closed)))
(assert (< (+ (ite (= p0 1) 1 0) (ite (= p1 1) 1 0) (ite (= p2 1) 1 0)) 2))
(assert (> (count p0 p1 1) 2))
(check-sat)
(pop)
; 10: cancellation that releases immediately loses live ownership.
(push)
(assert (and (= p0 1) (= p1 1) (= p2 0) (= slot 0) (= action 1)))
(assert cancelled)
(assert (< (count 0 p1 p2) (count p0 p1 p2)))
(check-sat)
(pop)
; 11: premature join of active worker violates physical-exit guard.
(push)
(assert (and (= p0 1) (= slot 0) (= action 3)))
(assert (and (distinct selected 0) (not joined)))
; Mutant accepts any occupied slot and clears it before physical exit.
(assert (< (count 0 p1 p2) (count p0 p1 p2)))
(check-sat)
(pop)
; 12: mutant reopening on a second close breaks sticky closure.
(push)
(assert (and closed (= action 4)))
; Mutant toggles closed on each close request.
(assert (and closed2 (not (ite (= action 4) (not closed) closed))))
(check-sat)
(pop)
