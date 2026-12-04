; ATP1 record framing arithmetic under the bounded direct project host contract.
; Mathematical integers; not a parser, byte encoder, JS implementation or compiler proof.
(set-logic QF_LIA)
(declare-const capacity Int)
(declare-const records Int)
(declare-const entry Int)
(declare-const index Int)
(declare-const offset Int)
(declare-const path_bytes Int)
(declare-const source_bytes Int)
(define-fun header-end () Int (+ offset 6))
(define-fun path-end () Int (+ header-end path_bytes))
(define-fun frame-end () Int (+ path-end source_bytes))
(define-fun admitted () Bool
  (and (<= 8 capacity) (<= capacity 65536)
       (<= 1 records) (<= records 16) (<= 0 entry) (< entry records)
       (<= 0 index) (< index records)
       (<= 8 offset) (<= offset capacity)
       (<= 1 path_bytes) (<= path_bytes 256)
       (<= 0 source_bytes) (<= frame-end capacity)))
; Every component occupies an ordered, disjoint interval in the buffer.
(push) (assert (and admitted
  (not (and (<= 8 offset) (< offset header-end) (< header-end path-end)
            (<= path-end frame-end) (<= frame-end capacity))))) (check-sat) (pop)
; Record writing strictly advances the cursor.
(push) (assert (and admitted (<= frame-end offset))) (check-sat) (pop)
; All wire-field values fit their declared unsigned encodings.
(push) (assert (and admitted
  (or (>= records 65536) (>= entry 65536) (>= path_bytes 65536)
      (>= source_bytes 4294967296)))) (check-sat) (pop)
; The next record starts at a valid cursor (inductive step).
(push) (assert (and admitted (not (and (<= 8 frame-end) (<= frame-end capacity)
  (<= (+ index 1) records))))) (check-sat) (pop)
; The full frame never exceeds the signed i32 ABI length domain.
(push) (assert (and admitted (or (< frame-end 0) (> frame-end 2147483647)))) (check-sat) (pop)
; Non-vacuity: empty source is valid; exact budget may be consumed; 16th record is representable.
(push) (assert (and admitted (= source_bytes 0))) (check-sat) (pop)
(push) (assert (and admitted (= capacity 65536) (= frame-end capacity))) (check-sat) (pop)
(push) (assert (and admitted (= records 16) (= index 15) (= entry 15))) (check-sat) (pop)
