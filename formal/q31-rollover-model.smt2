; Abstract atomic install and final settlement; not a C++ memory-model proof.
(set-logic QF_LIA)
(declare-const epoch Int)
(declare-const next-epoch Int)
(declare-const count Int)
(declare-const old-total Int)
(declare-const final-value Int)
(declare-const supplied Int)
(declare-const input-ok Bool)
(assert (> epoch 0))
(assert (<= epoch 9223372036854775807))
(assert (and (<= 0 count) (<= count 2)))
(define-fun install-ok ((e Int) (c Int)) Bool
 (and input-ok (> next-epoch e) (<= next-epoch 9223372036854775807) (= c 2)))
(define-fun settle-ok ((e Int) (c Int)) Bool (and (= supplied e) (= c 1)))
; Sequence settlement then installation.
(define-fun c1 () Int (ite (settle-ok epoch count) 2 count))
(define-fun t1 () Int (ite (settle-ok epoch count) (+ old-total final-value) old-total))
(define-fun installed () Bool (install-ok epoch c1))
(define-fun e2 () Int (ite installed next-epoch epoch))
(define-fun c2 () Int (ite installed 0 c1))
(define-fun t2 () Int (ite installed 0 t1))
; Nonvacuity: finishing old work can permit rollover.
(push) (assert (= count 1)) (assert (= supplied epoch)) (assert installed) (check-sat) (pop)
; Incomplete generation cannot install before settlement.
(push) (assert (< count 2)) (assert (install-ok epoch count)) (check-sat) (pop)
; Successful installation strictly increases epoch and publishes empty sum/coverage.
(push) (assert installed) (assert (or (<= e2 epoch) (not (= c2 0)) (not (= t2 0)))) (check-sat) (pop)
; Competing installer for the same epoch cannot commit twice.
(push) (assert installed) (assert (install-ok e2 c2)) (check-sat) (pop)
; Old-generation final settlement cannot enter the successor.
(push) (assert installed) (assert (= supplied epoch)) (assert (settle-ok e2 c2)) (check-sat) (pop)
; Rejected installation preserves the state after settlement.
(push) (assert (not installed)) (assert (or (not (= e2 epoch)) (not (= c2 c1)) (not (= t2 t1)))) (check-sat) (pop)
; Exhausted maximum epoch cannot wrap to a successor.
(push) (assert (= epoch 9223372036854775807)) (assert installed) (check-sat) (pop)
; Witness: an early install is denied, but retry after last settlement succeeds.
(push) (assert (= count 1)) (assert (= supplied epoch)) (assert (not (install-ok epoch count))) (assert installed) (check-sat) (pop)
; Omission witness: ignoring completion admits early install and discards unfinished work.
(push) (assert input-ok) (assert (> next-epoch epoch)) (assert (<= next-epoch 9223372036854775807)) (assert (< count 2)) (assert (not (install-ok epoch count))) (check-sat) (pop)
