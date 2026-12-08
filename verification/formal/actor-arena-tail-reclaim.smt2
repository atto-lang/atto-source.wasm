(set-logic QF_LIA)
(declare-const cap Int)
(declare-const top Int)
(declare-const start Int)
(declare-const len Int)
(declare-const liveStart Int)
(declare-const liveLen Int)
(assert (= cap 65536))
(assert (and (<= 0 start) (< 0 len) (= (+ start len) top) (<= top cap)))
; Any remaining live range is within the old prefix and disjoint from
; the coalesced released suffix [start, top).
(assert (and (<= 0 liveStart) (< 0 liveLen) (<= (+ liveStart liveLen) top)))
(assert (or (<= (+ liveStart liveLen) start) (>= liveStart top)))
; New top = start. Bounds.
(push) (assert (not (and (<= 0 start) (<= start top) (<= start cap)))) (check-sat) (pop)
; No remaining live range is cut off.
(push) (assert (> (+ liveStart liveLen) start)) (check-sat) (pop)
; Tail capacity increases by exactly the coalesced length.
(push) (assert (not (= (- cap start) (+ (- cap top) len)))) (check-sat) (pop)
; A non-empty reclaimed suffix strictly increases usable tail capacity.
(push) (assert (<= (- cap start) (- cap top))) (check-sat) (pop)
; Positive witnesses: full previous page and partially used page.
(push) (assert (= top cap)) (check-sat) (pop)
(push) (assert (and (= top 32) (= start 16) (= liveStart 0) (= liveLen 16))) (check-sat) (pop)
