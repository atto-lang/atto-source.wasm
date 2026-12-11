; Bounded eight-position coverage model. Does not authenticate partition values.
(set-logic ALL)
(define-fun pc ((x (_ BitVec 8))) Int
 (+ (ite (= ((_ extract 0 0) x) #b1) 1 0)
    (ite (= ((_ extract 1 1) x) #b1) 1 0)
    (ite (= ((_ extract 2 2) x) #b1) 1 0)
    (ite (= ((_ extract 3 3) x) #b1) 1 0)
    (ite (= ((_ extract 4 4) x) #b1) 1 0)
    (ite (= ((_ extract 5 5) x) #b1) 1 0)
    (ite (= ((_ extract 6 6) x) #b1) 1 0)
    (ite (= ((_ extract 7 7) x) #b1) 1 0)))
(define-fun subset ((a (_ BitVec 8)) (b (_ BitVec 8))) Bool (= (bvand a (bvnot b)) #x00))
(declare-const domain (_ BitVec 8))
(declare-const seen (_ BitVec 8))
(declare-const part (_ BitVec 8))
(declare-const other (_ BitVec 8))
(declare-const epoch Int)
(declare-const supplied Int)
(define-fun admissible () Bool (and (> epoch 0) (= supplied epoch) (not (= part #x00)) (subset part domain) (= (bvand part seen) #x00)))
(define-fun next () (_ BitVec 8) (ite admissible (bvor seen part) seen))
(define-fun count-next () Int (ite admissible (+ (pc seen) (pc part)) (pc seen)))
(assert (subset seen domain))
; Nonvacuity.
(push) (assert admissible) (check-sat) (pop)
; Exact cardinality and domain preservation.
(push) (assert (not (= (pc next) count-next))) (check-sat) (pop)
(push) (assert (not (subset next domain))) (check-sat) (pop)
; Equal count implies complete coverage.
(push) (assert (= count-next (pc domain))) (assert (not (= next domain))) (check-sat) (pop)
; Rejection of stale and overlapping partitions.
(push) (assert (not (= supplied epoch))) (assert admissible) (check-sat) (pop)
(push) (assert (not (= (bvand part seen) #x00))) (assert admissible) (check-sat) (pop)
; Disjoint accepted parts commute under union and counting.
(push) (assert admissible) (assert (subset other domain)) (assert (= (bvand other (bvor seen part)) #x00))
(assert (or (not (= (bvor (bvor seen part) other) (bvor (bvor seen other) part)))
            (not (= (pc (bvor (bvor seen part) other)) (+ (pc seen) (pc part) (pc other)))))) (check-sat) (pop)
; Omission control: counts alone can falsely imply complete coverage.
(push) (assert (= domain #x0f)) (assert (= seen #x03)) (assert (= part #x03))
(assert (= (+ (pc seen) (pc part)) (pc domain))) (assert (not (= (bvor seen part) domain))) (check-sat) (pop)
