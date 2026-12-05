; Abstract sequential replay-window state transitions, not compiler lowering,
; authenticated transport, physical allocation, or concurrent actor proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const floor Int)
(declare-const ack Int)
(declare-const sent Int)
(declare-const produced Int)
(declare-const count Int)
(declare-const endpoint Int)
(declare-const correct-gen Bool)
(declare-const valid-bytes Bool)
(define-fun max-offset () Int 2147483647)
(define-fun inv ((f Int) (a Int) (s Int) (p Int)) Bool
  (and (<= 0 f) (<= f a) (<= a s) (<= s p) (<= p max-offset) (<= (- p f) cap)))
(assert (and (<= 1 cap) (<= cap 2097152) (inv floor ack sent produced)))
(define-fun append-ok () Bool
  (and correct-gen valid-bytes (<= 1 count) (<= count 65536)
       (<= produced (- max-offset count)) (<= count (- cap (- produced ack)))))
(define-fun send-ok () Bool (and correct-gen (<= sent endpoint) (<= endpoint produced)))
(define-fun ack-ok () Bool (and correct-gen (<= ack endpoint) (<= endpoint sent)))
(define-fun p1 () Int (ite append-ok (+ produced count) produced))
(define-fun f1 () Int (ite (and append-ok (> (- p1 floor) cap)) (- p1 cap) floor))
(define-fun s1 () Int (ite send-ok endpoint sent))
(define-fun a1 () Int (ite ack-ok endpoint ack))
; Each individual operation preserves the invariant.
(push) (assert (not (inv f1 ack sent p1))) (check-sat) (pop)
(push) (assert (not (inv floor ack s1 produced))) (check-sat) (pop)
(push) (assert (not (inv floor a1 sent produced))) (check-sat) (pop)
; No rollback or implicit send/ACK; denied append is metadata-atomic.
(push) (assert (or (< p1 produced) (< f1 floor) (< s1 sent) (< a1 ack))) (check-sat) (pop)
(push) (assert (and (not append-ok) (or (distinct p1 produced) (distinct f1 floor)))) (check-sat) (pop)
; Stale incarnation cannot alter the state via any modeled operation.
(push) (assert (and (not correct-gen) (or (distinct p1 produced) (distinct f1 floor) (distinct s1 sent) (distinct a1 ack)))) (check-sat) (pop)
; New write and old unacknowledged byte are distinct and less than cap apart.
; Thus their mathematical modulo-cap ring positions cannot coincide.
(declare-const i Int)
(declare-const old Int)
(push) (assert (and append-ok (<= 0 i) (< i count) (<= ack old) (< old produced)))
(assert (or (<= (- (+ produced i) old) 0) (>= (- (+ produced i) old) cap))) (check-sat) (pop)
; No retained unacknowledged offset is lost after append.
(push) (assert (and append-ok (<= ack old) (< old produced) (< old f1))) (check-sat) (pop)
; ACK cannot exceed sent; send cannot exceed produced; exhausted offsets stay put.
(push) (assert (or (> a1 sent) (> s1 produced) (and (= produced max-offset) (distinct p1 produced)))) (check-sat) (pop)
; SAT controls: wrap with safe floor advancement; stale valid-size denial;
; duplicate ACK; and an overflow/alias witness when capacity guard is removed.
(push) (assert (and append-ok (> f1 floor))) (check-sat) (pop)
(push) (assert (and (not correct-gen) valid-bytes (= count 1) (< produced max-offset) (<= count (- cap (- produced ack))))) (check-sat) (pop)
(push) (assert (and ack-ok (= endpoint ack) (= a1 ack))) (check-sat) (pop)
(push) (assert (and correct-gen valid-bytes (<= 1 count) (<= count 65536) (<= (+ produced count) max-offset) (<= 0 i) (< i count) (<= ack old) (< old produced) (= (- (+ produced i) old) cap))) (check-sat) (pop)
