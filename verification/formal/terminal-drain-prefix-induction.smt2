; Host-only refinement, not extracted code or proof of physical reclamation.
(set-logic QF_BV)
(define-sort U () (_ BitVec 32))
(define-fun reject () U #xffffffff)
(define-fun reducer ((p U) (e U)) U
  (ite (= p #x00000000) (ite (= e #x00000000) #x00000001 reject)
  (ite (= p #x00000001) (ite (= e #x00000001) #x00000002 (ite (= e #x00000002) #x00000005 reject))
  (ite (= p #x00000002) (ite (= e #x00000003) #x00000003 reject)
  (ite (= p #x00000003) (ite (= e #x00000004) #x00000004 (ite (= e #x00000005) #x00000005 reject)) reject)))))
(define-fun next ((p U) (e U)) U (ite (= (reducer p e) reject) p (reducer p e)))
; Prefix IDs represent [], [0], [0,1], [0,1,3], [0,1,3,4], [0,2], [0,1,3,5].
(define-fun project ((h U)) U (ite (= h #x00000006) #x00000005 h))
(define-fun prefix-step ((h U) (e U)) U
  (ite (and (= h #x00000000) (= e #x00000000)) #x00000001
  (ite (and (= h #x00000001) (= e #x00000001)) #x00000002
  (ite (and (= h #x00000001) (= e #x00000002)) #x00000005
  (ite (and (= h #x00000002) (= e #x00000003)) #x00000003
  (ite (and (= h #x00000003) (= e #x00000004)) #x00000004
  (ite (and (= h #x00000003) (= e #x00000005)) #x00000006 h)))))))
(declare-const h U)
(declare-const e U)
(define-fun valid () Bool (bvult h #x00000007))
; Base case, closure, transition refinement, acceptance correspondence, refund correspondence.
(push) (assert (distinct (project #x00000000) #x00000000)) (check-sat) (pop)
(push) (assert valid) (assert (bvuge (prefix-step h e) #x00000007)) (check-sat) (pop)
(push) (assert valid) (assert (distinct (next (project h) e) (project (prefix-step h e)))) (check-sat) (pop)
(push) (assert valid) (assert (xor (distinct (reducer (project h) e) reject) (distinct (prefix-step h e) h))) (check-sat) (pop)
(push) (assert valid) (assert (xor (= (next (project h) e) #x00000004) (= (prefix-step h e) #x00000004))) (check-sat) (pop)
; Product refinement: only the selected lane advances; the other retains its prefix and phase.
(declare-const k U)
(declare-const lane Bool)
(define-fun h2 () U (ite lane h (prefix-step h e)))
(define-fun k2 () U (ite lane (prefix-step k e) k))
(define-fun p2 () U (ite lane (project h) (next (project h) e)))
(define-fun q2 () U (ite lane (next (project k) e) (project k)))
(push) (assert valid) (assert (bvult k #x00000007))
(assert (or (distinct p2 (project h2)) (distinct q2 (project k2)))) (check-sat) (pop)
; A broadcast mutant updates both lanes; a refund mutant conflates quarantine with confirmed.
(push) (assert valid) (assert (bvult k #x00000007)) (assert lane)
(assert (distinct (next (project h) e) (project h2))) (check-sat) (pop)
(push) (assert valid) (assert (= h #x00000006))
(assert (xor (or (= (project h) #x00000004) (= (project h) #x00000005)) (= h #x00000004))) (check-sat) (pop)
; Nonvacuity: select each quarantine route and confirmation in the product.
(push) (assert (= h #x00000001)) (assert (= e #x00000002)) (assert (= (prefix-step h e) #x00000005)) (check-sat) (pop)
(push) (assert (= h #x00000003)) (assert (= e #x00000005)) (assert (= (prefix-step h e) #x00000006)) (check-sat) (pop)
(push) (assert (= h #x00000003)) (assert (= e #x00000004)) (assert (= (prefix-step h e) #x00000004)) (check-sat) (pop)
