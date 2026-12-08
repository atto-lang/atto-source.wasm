; Full-width abstract cleanup transitions. Capacity and ordinal are unsigned.
; Does not model JS execution, allocation, or concurrent actor scheduling.
(set-logic QF_BV)
(declare-const cap (_ BitVec 64))
(declare-const n (_ BitVec 64))
(declare-const k (_ BitVec 64))
(declare-const m (_ BitVec 64))
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun maxcap () (_ BitVec 64) (_ bv64 64))
(define-fun prefix ((x (_ BitVec 64))) (_ BitVec 64)
  (bvsub (bvshl one x) one))
(define-fun valid ((c (_ BitVec 64)) (x (_ BitVec 64))) Bool
  (and (bvule c maxcap)
       (= (bvand x (bvnot (prefix c))) zero)
       (= (bvand x (bvadd x one)) zero)))
(define-fun init ((x (_ BitVec 64)) (i (_ BitVec 64))) (_ BitVec 64)
  (bvor x (bvshl one i)))
(define-fun drop ((x (_ BitVec 64)) (i (_ BitVec 64))) (_ BitVec 64)
  (bvand x (bvnot (bvshl one i))))
(define-fun admitted () Bool (and (bvule n cap) (bvule cap maxcap) (= m (prefix n))))
; Uniqueness: a changed, valid initialization at an in-range index must be next.
(push) (assert (and admitted (bvult k cap) (distinct (init m k) m)
  (valid cap (init m k)) (distinct k n))) (check-sat) (pop)
; Uniqueness: a changed, valid drop must be the top initialized slot.
(push) (assert (and admitted (bvult k cap) (distinct (drop m k) m)
  (valid cap (drop m k)) (or (= n zero) (distinct k (bvsub n one))))) (check-sat) (pop)
; Init/drop round trip preserves all 64 bits, including capacity 64.
(push) (assert (and admitted (bvult n cap) (distinct (drop (init m n) n) m))) (check-sat) (pop)
; Drop/init round trip preserves all bits of a nonempty admitted prefix.
(push) (assert (and admitted (bvugt n zero)
  (distinct (init (drop m (bvsub n one)) (bvsub n one)) m))) (check-sat) (pop)
; Full mask cannot undergo any changed valid in-range initialization.
(push) (assert (and admitted (= n cap) (bvult k cap)
  (distinct (init m k) m))) (check-sat) (pop)
; Empty mask cannot undergo any changed drop.
(push) (assert (and admitted (= n zero) (bvult k cap)
  (distinct (drop m k) m))) (check-sat) (pop)
; Witness: bit 63 is genuinely initializable; no signed truncation at full width.
(push) (assert (and admitted (= cap maxcap) (= n (_ bv63 64))
  (= k n) (valid cap (init m k)) (= (init m k) #xffffffffffffffff))) (check-sat) (pop)
; Witness: a non-top drop changes the mask and creates an illegal hole.
(push) (assert (and admitted (= cap maxcap) (= n maxcap) (= k zero)
  (distinct (drop m k) m) (not (valid cap (drop m k))))) (check-sat) (pop)
; Witness: a skipped init changes the mask but is not a valid prefix.
(push) (assert (and admitted (= cap maxcap) (= n one) (= k (_ bv63 64))
  (distinct (init m k) m) (not (valid cap (init m k))))) (check-sat) (pop)
; Witness: reinitialization of an occupied ordinal is an unchanged mask.
(push) (assert (and admitted (= cap maxcap) (= n one) (= k zero)
  (= (init m k) m) (valid cap (init m k)))) (check-sat) (pop)
