; Three-position abstract exact subtotal model over a trusted sealed snapshot.
; Values represent mathematical products; not cryptographic or compiler proof.
(set-logic QF_LIA)
(declare-const a Int)(declare-const b Int)(declare-const c Int)
(declare-const epoch Int)(declare-const supplied Int)(declare-const sealed Bool)
(declare-const sa Bool)(declare-const sb Bool)(declare-const sc Bool)
(declare-const pa Bool)(declare-const pb Bool)(declare-const pc Bool)
(declare-const old Int)(declare-const claim Int)
(define-fun subtotal ((x Bool)(y Bool)(z Bool)) Int (+ (ite x a 0) (ite y b 0) (ite z c 0)))
(define-fun size ((x Bool)(y Bool)(z Bool)) Int (+ (ite x 1 0) (ite y 1 0) (ite z 1 0)))
(define-fun structural () Bool (and sealed (> epoch 0) (= supplied epoch) (or pa pb pc) (not (or (and sa pa) (and sb pb) (and sc pc)))))
(define-fun admitted () Bool (and structural (= claim (subtotal pa pb pc))))
(define-fun na () Bool (or sa (and admitted pa)))
(define-fun nb () Bool (or sb (and admitted pb)))
(define-fun nc () Bool (or sc (and admitted pc)))
(define-fun next () Int (ite admitted (+ old claim) old))
(assert (= old (subtotal sa sb sc)))
; Nonvacuity and preservation of the exact subtotal invariant.
(push) (assert admitted) (check-sat) (pop)
(push) (assert (not (= next (subtotal na nb nc)))) (check-sat) (pop)
; Complete coverage yields the exact whole snapshot sum.
(push) (assert (= (size na nb nc) 3)) (assert (not (= next (+ a b c)))) (check-sat) (pop)
; Wrong values, stale epochs and unsealed snapshots cannot pass.
(push) (assert admitted) (assert (not (= claim (subtotal pa pb pc)))) (check-sat) (pop)
(push) (assert admitted) (assert (not (= epoch supplied))) (check-sat) (pop)
(push) (assert admitted) (assert (not sealed)) (check-sat) (pop)
; Rejected operations preserve both the sum and membership.
(push) (assert (not admitted)) (assert (or (not (= next old)) (not (= na sa)) (not (= nb sb)) (not (= nc sc)))) (check-sat) (pop)
; Omit value check: a structurally correct interval admits a wrong value.
(push) (assert structural) (assert (= a 1)) (assert pa) (assert (not pb)) (assert (not pc)) (assert (= claim 2)) (assert (not (= (+ old claim) (subtotal (or sa pa) (or sb pb) (or sc pc))))) (check-sat) (pop)
