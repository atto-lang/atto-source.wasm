; Unbounded natural-counter abstraction. Serialized, trusted completion events.
; Not a refinement proof of the production runtime or a liveness guarantee.
(set-logic QF_LIA)
(define-fun valid ((p Int) (a Int) (b Int) (c Int)) Bool
  (and (<= 0 p) (<= p 2) (<= 0 a) (<= 0 b) (<= 0 c)
       (=> (= p 2) (= (+ a b c) 0))))
(define-fun delta ((p Int) (n Int) (e Int) (i Int)) Int
  (ite (and (= p 0) (= e i)) 1
    (ite (and (< p 2) (> n 0) (= e (+ i 3))) (- 1) 0)))
(define-fun phase ((p Int) (debt Int) (e Int)) Int
  (ite (and (= p 0) (= e 6)) (ite (= debt 0) 2 1)
    (ite (and (= p 0) (= e 7)) 1
      (ite (and (= p 1) (= e 8) (= debt 0)) 2 p))))
(declare-const p Int)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const e Int)
(define-fun debt () Int (+ a b c))
(define-fun na () Int (+ a (delta p a e 0)))
(define-fun nb () Int (+ b (delta p b e 1)))
(define-fun nc () Int (+ c (delta p c e 2)))
(define-fun np () Int (phase p debt e))
(define-fun remaining () Int (+ na nb nc))
(assert (valid p a b c))
; Inductive closure, including nonnegative debt and no removal with debt.
(push) (assert (not (valid np na nb nc))) (check-sat) (pop)
; Quiescence is monotone and cannot admit more debt.
(push) (assert (= p 1)) (assert (or (= np 0) (> remaining debt))) (check-sat) (pop)
; Removed state is absorbing.
(push) (assert (= p 2)) (assert (or (distinct np p) (distinct remaining 0))) (check-sat) (pop)
; No premature removal, even on fault or explicit destroy.
(push) (assert (> debt 0)) (assert (= np 2)) (check-sat) (pop)
; Fault closes admission and retains nonempty tenants.
(push) (assert (= p 0)) (assert (= e 6)) (assert (distinct np (ite (= debt 0) 2 1))) (check-sat) (pop)
; A successful completion decrements exactly one category and total by one.
(push) (assert (< p 2)) (assert (or (and (= e 3) (> a 0)) (and (= e 4) (> b 0)) (and (= e 5) (> c 0)))) (assert (distinct remaining (- debt 1))) (check-sat) (pop)
; Quiescent successful completion strictly decreases a natural rank.
(push) (assert (= p 1)) (assert (or (and (= e 3) (> a 0)) (and (= e 4) (> b 0)) (and (= e 5) (> c 0)))) (assert (>= remaining debt)) (check-sat) (pop)
; Unknown event is a stutter, not a transition.
(push) (assert (or (< e 0) (> e 8))) (assert (or (distinct np p) (distinct na a) (distinct nb b) (distinct nc c))) (check-sat) (pop)
; Mutation witnesses: omit each debt category from the retirement guard.
(push) (assert (= p 0)) (assert (= e 6)) (assert (> a 0)) (assert (= (+ b c) 0)) (assert (= (phase p (+ b c) e) 2)) (check-sat) (pop)
(push) (assert (= p 0)) (assert (= e 6)) (assert (> b 0)) (assert (= (+ a c) 0)) (assert (= (phase p (+ a c) e) 2)) (check-sat) (pop)
(push) (assert (= p 0)) (assert (= e 6)) (assert (> c 0)) (assert (= (+ a b) 0)) (assert (= (phase p (+ a b) e) 2)) (check-sat) (pop)
; Mutation: a single completion clears a whole category, losing debt.
(push) (assert (= p 1)) (assert (= e 3)) (assert (> a 1)) (assert (distinct (+ b c) remaining)) (check-sat) (pop)
