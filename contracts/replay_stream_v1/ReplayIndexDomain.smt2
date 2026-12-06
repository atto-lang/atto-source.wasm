; Arithmetic domain bridge for replay_stream.atto d223d1ac27c0684214173a8d87429f5aae5484ec.
; Integer.rem and mathematical modulo agree for nonnegative dividend and positive divisor,
; conditional on the documented integer remainder semantics. Not a lowering proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const floor Int)
(declare-const ack Int)
(declare-const sent Int)
(declare-const produced Int)
(declare-const count Int)
(declare-const i Int)
(declare-const offset Int)
(declare-const maximum Int)
(define-fun max-offset () Int 2147483647)
(assert (and (<= 1 cap) (<= cap 2097152)
             (<= 0 floor) (<= floor ack) (<= ack sent) (<= sent produced)
             (<= produced max-offset) (<= (- produced floor) cap)))
(define-fun append-index-active () Bool
  (and (<= 1 count) (<= count 65536) (<= produced (- max-offset count))
       (<= count (- cap (- produced ack))) (<= 0 i) (< i count)))
(define-fun read-index-active () Bool
  (and (<= floor offset) (<= offset produced) (<= 1 maximum) (<= maximum 65536)
       (<= 0 i) (< i maximum) (< i (- produced offset))))
; Both dividend expressions are nonnegative and fit the admitted signed offset domain.
(push) (assert (and append-index-active (or (< (+ produced i) 0) (>= (+ produced i) max-offset)))) (check-sat) (pop)
(push) (assert (and read-index-active (or (< (+ offset i) 0) (>= (+ offset i) max-offset)))) (check-sat) (pop)
; A read index is in the retained interval, not at the exclusive end.
(push) (assert (and read-index-active (or (< (+ offset i) floor) (>= (+ offset i) produced)))) (check-sat) (pop)
; The append index is in the newly committed interval.
(push) (assert (and append-index-active (or (< (+ produced i) produced) (>= (+ produced i) (+ produced count))))) (check-sat) (pop)
; SAT controls at the last valid offset, for append and read respectively.
(push) (assert (and append-index-active (= (+ produced i) (- max-offset 1)))) (check-sat) (pop)
(push) (assert (and read-index-active (= (+ offset i) (- max-offset 1)))) (check-sat) (pop)
