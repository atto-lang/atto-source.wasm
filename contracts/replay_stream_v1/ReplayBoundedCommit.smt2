; Proposed preallocated ring + bounded scratch commit, not compiler/runtime proof.
; Assumes owner-exclusive, allocation-free, non-suspending publication.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const start Int)
(declare-const n Int)
(declare-const i Int)
(declare-const j Int)
(declare-const completed Int)
(declare-const allocation-ok Bool)
(declare-const cancel-before Bool)
(declare-const cancel-after Bool)
(assert (and (<= 1 cap) (<= cap 2097152) (<= 0 start) (< start cap)
             (<= 1 n) (<= n 65536) (<= n cap)
             (<= 0 completed) (<= completed n)))
(define-fun slot ((k Int)) Int
  (ite (< (+ start k) cap) (+ start k) (- (+ start k) cap)))
(define-fun commit () Bool (and allocation-ok (not cancel-before) (= completed n)))
; Receipt states: 0 = rejected/uncommitted, 1 = committed. Late cancellation
; cannot turn a published append into a retryable uncommitted result.
(define-fun receipt () Int (ite commit 1 0))
; Scratch usage is at most the admitted chunk, never the whole ring by necessity.
(push) (assert (or (> completed 65536) (> completed cap) (< completed 0))) (check-sat) (pop)
; One-wrap slot computation stays inside the ring for every admitted byte.
(push) (assert (and (<= 0 i) (< i n) (or (< (slot i) 0) (>= (slot i) cap)))) (check-sat) (pop)
; No two distinct staged bytes overwrite the same slot during one commit.
(push) (assert (and (<= 0 i) (< i j) (< j n) (= (slot i) (slot j)))) (check-sat) (pop)
; No incomplete, failed or pre-cancelled staging may commit.
(push) (assert (and commit (or (< completed n) (not allocation-ok) cancel-before))) (check-sat) (pop)
; Full, admitted, non-cancelled staging commits even if cancellation is later.
(push) (assert (and allocation-ok (not cancel-before) (= completed n) (not commit))) (check-sat) (pop)
(push) (assert (and commit cancel-after (= receipt 0))) (check-sat) (pop)
(push) (assert (and (not commit) (= receipt 1))) (check-sat) (pop)
; Feasible controls: wrapping commit, cancellation before/after publication.
(push) (assert (and commit (= start (- cap 1)) (> n 1) (= (slot 1) 0))) (check-sat) (pop)
(push) (assert (and allocation-ok (= completed n) cancel-before (= receipt 0))) (check-sat) (pop)
(push) (assert (and commit cancel-after (= receipt 1))) (check-sat) (pop)
; Mutations: omitting wrap can exceed the ring; letting late cancellation
; override the receipt can misreport an already committed append.
(push) (assert (and (<= 0 i) (< i n) (>= (+ start i) cap))) (check-sat) (pop)
(push) (assert (and commit cancel-after (= (ite cancel-after 0 receipt) 0))) (check-sat) (pop)
