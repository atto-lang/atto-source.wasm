; Abstract failure-atomic append protocol, not a claim about replay_stream.atto.
; A private staged write is invisible until one atomic publication. Array
; indices here are logical storage slots; allocation and concurrency are abstract.
(set-logic QF_AUFLIA)
(declare-const before (Array Int Int))
(declare-const staged (Array Int Int))
(declare-const cap Int)
(declare-const floor Int)
(declare-const ack Int)
(declare-const sent Int)
(declare-const produced Int)
(declare-const count Int)
(declare-const completed Int)
(declare-const cancelled Bool)
(declare-const allocation-ok Bool)
(declare-const slot Int)
(declare-const byte Int)
(define-fun inv ((f Int) (a Int) (s Int) (p Int)) Bool
  (and (<= 0 f) (<= f a) (<= a s) (<= s p) (<= p 2147483647)
       (<= (- p f) cap)))
(assert (and (<= 1 cap) (<= cap 2097152) (inv floor ack sent produced)
             (<= 1 count) (<= count 65536) (<= (+ produced count) 2147483647)
             (<= count (- cap (- produced ack))) (<= 0 completed) (<= completed count)
             (<= 0 slot) (< slot cap) (<= 0 byte) (<= byte 255)))
(define-fun publish () Bool (and allocation-ok (not cancelled) (= completed count)))
(define-fun p1 () Int (ite publish (+ produced count) produced))
(define-fun f1 () Int (ite (and publish (> (- p1 floor) cap)) (- p1 cap) floor))
(define-fun visible () (Array Int Int) (ite publish staged before))
; Failure or cancellation before publication leaves all visible bytes unchanged.
(push) (assert (and (not allocation-ok) (distinct visible before))) (check-sat) (pop)
(push) (assert (and cancelled (distinct visible before))) (check-sat) (pop)
(push) (assert (and (< completed count) (or (distinct visible before) (distinct p1 produced) (distinct f1 floor)))) (check-sat) (pop)
; Publication preserves ordered metadata and publishes both data and watermark.
(push) (assert (not (inv f1 ack sent p1))) (check-sat) (pop)
(push) (assert (and publish (or (distinct visible staged) (distinct p1 (+ produced count))))) (check-sat) (pop)
; Any denied publication leaves metadata unchanged, even after staged writes.
(push) (assert (and (not publish) (or (distinct p1 produced) (distinct f1 floor)))) (check-sat) (pop)
; Positive controls: success, cancellation after complete staging, partial failure.
(push) (assert (and publish (distinct staged before))) (check-sat) (pop)
(push) (assert (and cancelled allocation-ok (= completed count) (distinct staged before))) (check-sat) (pop)
(push) (assert (and (not allocation-ok) (> completed 0) (< completed count) (distinct staged before))) (check-sat) (pop)
; Mutation: direct visible writes before publication can change bytes despite failure.
; At cap=2, produced=2, ack=sent=1, floor=0, count=1, slot 0 is an
; acknowledged but retained byte; overwriting it before commit is observable.
(push) (assert (and (= cap 2) (= floor 0) (= ack 1) (= sent 1) (= produced 2)
  (= count 1) (= slot 0) (= completed 1) cancelled
  (distinct (store before slot byte) before))) (check-sat) (pop)
