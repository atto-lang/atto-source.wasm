; Abstract serialized admission over four positions; not a C++ memory-model proof.
(set-logic ALL)
(declare-const seen (_ BitVec 4))
(declare-const a (_ BitVec 4))
(declare-const b (_ BitVec 4))
(declare-const epoch Int)
(declare-const ea Int)
(declare-const eb Int)
(declare-const va Bool)
(declare-const vb Bool)
(declare-const sealed Bool)
(define-fun admissible ((s (_ BitVec 4)) (p (_ BitVec 4)) (e Int) (v Bool)) Bool
 (and sealed (> epoch 0) (= e epoch) v (not (= p #x0)) (= (bvand s p) #x0)))
(define-fun accepted-a () Bool (admissible seen a ea va))
(define-fun sa () (_ BitVec 4) (ite accepted-a (bvor seen a) seen))
(define-fun accepted-b () Bool (admissible sa b eb vb))
(define-fun sab () (_ BitVec 4) (ite accepted-b (bvor sa b) sa))
(define-fun ba-first () Bool (admissible seen b eb vb))
(define-fun sb () (_ BitVec 4) (ite ba-first (bvor seen b) seen))
(define-fun ab-second () Bool (admissible sb a ea va))
(define-fun sba () (_ BitVec 4) (ite ab-second (bvor sb a) sb))
; Nonvacuity: two distinct partitions can both commit.
(push) (assert accepted-a) (assert accepted-b) (check-sat) (pop)
; Overlapping accepted partitions are impossible in a serialized history.
(push) (assert accepted-a) (assert accepted-b) (assert (not (= (bvand a b) #x0))) (check-sat) (pop)
; Duplicate cannot be accepted twice, even under the reverse order.
(push) (assert (= a b)) (assert (or (and accepted-a accepted-b) (and ba-first ab-second))) (check-sat) (pop)
; Disjoint submissions commute, including denied operations.
(push) (assert (= (bvand a b) #x0)) (assert (or (not (= sab sba)) (not (= accepted-a ab-second)) (not (= accepted-b ba-first)))) (check-sat) (pop)
; Neither stale nor value-invalid submissions can commit.
(push) (assert (or (and accepted-a (or (not (= ea epoch)) (not va))) (and accepted-b (or (not (= eb epoch)) (not vb))))) (check-sat) (pop)
; A rejected second submission cannot change the state.
(push) (assert (not accepted-b)) (assert (not (= sab sa))) (check-sat) (pop)
; Mutation witness: check both against the same pre-commit state.
(push) (assert (= a b)) (assert accepted-a) (assert (admissible seen b eb vb)) (check-sat) (pop)
