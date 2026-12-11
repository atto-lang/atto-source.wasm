; Lazy ring storage extent for replay_stream.atto d223d1ac27c0684214173a8d87429f5aae5484ec.
; Sequential mathematical model conditional on successful array operations,
; nonnegative remainder semantics and the existing offset/capacity invariant.
; No claim of allocation failure atomicity, physical bytes, compiler or concurrency.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const p Int)
(declare-const f Int)
(declare-const a Int)
(declare-const count Int)
(declare-const i Int)
(declare-const read-offset Int)
(declare-const write-slot Int)
(declare-const read-slot Int)
(define-fun extent ((n Int)) Int (ite (< n cap) n cap))
(assert (and (<= 1 cap) (<= cap 2097152) (<= 0 f) (<= f a) (<= a p)
             (<= p 2147483647) (<= (- p f) cap)))
(define-fun write-active () Bool
  (and (<= 1 count) (<= count 65536) (<= (+ p count) 2147483647)
       (<= (+ p count) (+ a cap)) (<= 0 i) (< i count)))
(define-fun pos () Int (+ p i))
; Necessary properties of remainder; no variable-divisor SMT approximation claimed.
(assert (=> write-active (and (<= 0 write-slot) (< write-slot cap)
  (=> (< pos cap) (= write-slot pos)))))
(define-fun append-slot () Bool (= write-slot (extent pos)))
(define-fun next-extent () Int (ite append-slot (+ (extent pos) 1) (extent pos)))
(define-fun read-active () Bool (and (<= f read-offset) (< read-offset p)))
(assert (=> read-active (and (<= 0 read-slot) (< read-slot cap)
  (=> (< read-offset cap) (= read-slot read-offset)))))
; No gap, and no invalid indexed overwrite during a successful append.
(push) (assert (and write-active (> write-slot (extent pos)))) (check-sat) (pop)
(push) (assert (and write-active (not append-slot) (>= write-slot (extent pos)))) (check-sat) (pop)
; Each successful step preserves the lazy extent; it never exceeds capacity.
(push) (assert (and write-active (distinct next-extent (extent (+ pos 1))))) (check-sat) (pop)
(push) (assert (and write-active (or (< next-extent 0) (> next-extent cap)))) (check-sat) (pop)
; Every retained read indexes an existing slot.
(push) (assert (and read-active (>= read-slot (extent p)))) (check-sat) (pop)
; Positive witnesses: initial growth, full-ring overwrite, retained read.
(push) (assert (and write-active (= p 0) (= i 0) append-slot)) (check-sat) (pop)
(push) (assert (and write-active (>= pos cap) (not append-slot))) (check-sat) (pop)
(push) (assert (and read-active (= p cap) (= read-offset (- p 1)))) (check-sat) (pop)
