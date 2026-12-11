; Abstract bounded Q31 partition combine, with canonical nonnegative remainder.
; Counts are disjoint partition sizes supplied by the caller; no provenance proof.
(set-logic QF_LIA)
(define-fun B () Int 2147483648)
(define-fun valid ((h Int) (r Int) (n Int)) Bool
 (and (<= 0 n) (<= n 65536) (<= 0 r) (< r B)
      (<= (* n (- 2147483647)) h) (<= h (* n B))
      (or (< h (* n B)) (= r 0))))
(define-fun sum ((h Int) (r Int)) Int (+ (* h B) r))
(define-fun carry ((a Int) (b Int)) Int (ite (>= (+ a b) B) 1 0))
(define-fun ch ((h Int) (r Int) (j Int) (s Int)) Int (+ h j (carry r s)))
(define-fun cr ((r Int) (s Int)) Int (- (+ r s) (* B (carry r s))))
(declare-const h Int) (declare-const r Int) (declare-const n Int)
(declare-const j Int) (declare-const s Int) (declare-const m Int)
(declare-const k Int) (declare-const t Int) (declare-const p Int)
(define-fun pair-ok () Bool (and (valid h r n) (valid j s m) (<= (+ n m) 65536)))
(define-fun triple-ok () Bool (and pair-ok (valid k t p) (<= (+ n m p) 65536)))
; Nonvacuity.
(push) (assert triple-ok) (check-sat) (pop)
; Exact sum and canonical range closure.
(push) (assert pair-ok) (assert (not (= (sum (ch h r j s) (cr r s)) (+ (sum h r) (sum j s))))) (check-sat) (pop)
(push) (assert pair-ok) (assert (not (valid (ch h r j s) (cr r s) (+ n m)))) (check-sat) (pop)
; Intermediate addition fits signed i64.
(push) (assert pair-ok) (assert (or (> (+ h j) 9223372036854775807) (< (+ h j) (- 9223372036854775808)) (> (ch h r j s) 9223372036854775807) (< (ch h r j s) (- 9223372036854775808)) (> (+ r s) 9223372036854775807))) (check-sat) (pop)
; Associative canonical limbs; commutative canonical limbs.
(push) (assert triple-ok) (assert (or (not (= (ch (ch h r j s) (cr r s) k t) (ch h r (ch j s k t) (cr s t)))) (not (= (cr (cr r s) t) (cr r (cr s t)))))) (check-sat) (pop)
(push) (assert pair-ok) (assert (or (not (= (ch h r j s) (ch j s h r))) (not (= (cr r s) (cr s r))))) (check-sat) (pop)
; Identity empty partition.
(push) (assert (valid h r n)) (assert (or (not (= (ch h r 0 0) h)) (not (= (cr r 0) r)))) (check-sat) (pop)
; Missing carry counterexample, valid endpoint controls.
(push) (assert pair-ok) (assert (= r (- B 1))) (assert (= s 1)) (assert (not (= (sum (+ h j) (cr r s)) (+ (sum h r) (sum j s))))) (check-sat) (pop)
(push) (assert (valid h r n)) (assert (= n 65536)) (assert (= h (* n B))) (assert (= r 0)) (check-sat) (pop)
(push) (assert (valid h r n)) (assert (= h (* n B))) (assert (> r 0)) (check-sat) (pop)
