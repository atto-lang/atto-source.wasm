; Source-level symbolic transcription of the host C reducer.
; This is not a compiler translation validation or a physical cleanup proof.
(set-logic QF_BV)
(define-fun reject () (_ BitVec 32) #xffffffff)
(define-fun reducer ((p (_ BitVec 32)) (e (_ BitVec 32))) (_ BitVec 32)
  (ite (= p #x00000000) (ite (= e #x00000000) #x00000001 reject)
  (ite (= p #x00000001) (ite (= e #x00000001) #x00000002 (ite (= e #x00000002) #x00000005 reject))
  (ite (= p #x00000002) (ite (= e #x00000003) #x00000003 reject)
  (ite (= p #x00000003) (ite (= e #x00000004) #x00000004 (ite (= e #x00000005) #x00000005 reject)) reject)))))
(define-fun admitted ((p (_ BitVec 32)) (e (_ BitVec 32)) (q (_ BitVec 32))) Bool
  (or (and (= p #x00000000) (= e #x00000000) (= q #x00000001))
      (and (= p #x00000001) (= e #x00000001) (= q #x00000002))
      (and (= p #x00000001) (= e #x00000002) (= q #x00000005))
      (and (= p #x00000002) (= e #x00000003) (= q #x00000003))
      (and (= p #x00000003) (= e #x00000004) (= q #x00000004))
      (and (= p #x00000003) (= e #x00000005) (= q #x00000005))))
(define-fun refund ((p (_ BitVec 32))) Bool (= p #x00000004))
(define-fun next ((p (_ BitVec 32)) (e (_ BitVec 32))) (_ BitVec 32)
  (ite (= (reducer p e) reject) p (reducer p e)))
(declare-const p (_ BitVec 32))
(declare-const e (_ BitVec 32))
(declare-const q (_ BitVec 32))
; 1: admitted results iff independently specified relation (including no extra target).
(push) (assert (xor (= (reducer p e) q) (admitted p e q))) (assert (not (= q reject))) (check-sat) (pop)
; 2: all invalid u32 phase/event values are rejected.
(push) (assert (or (bvuge p #x00000006) (bvuge e #x00000006))) (assert (distinct (reducer p e) reject)) (check-sat) (pop)
; 3: valid state remains valid under all events (rejection is stutter).
(push) (assert (bvult p #x00000006)) (assert (bvuge (next p e) #x00000006)) (check-sat) (pop)
; 4: confirmed and quarantined are absorbing.
(push) (assert (or (= p #x00000004) (= p #x00000005))) (assert (distinct (next p e) p)) (check-sat) (pop)
; 5: refund cannot newly become true without reclaiming + confirm.
(push) (assert (not (refund p))) (assert (refund (next p e))) (assert (not (and (= p #x00000003) (= e #x00000004)))) (check-sat) (pop)
; 6: out-of-domain phases cannot be refundable.
(push) (assert (bvuge p #x00000006)) (assert (refund p)) (check-sat) (pop)
; 7-9: mutation witnesses: ignoring phase, truncating event, refunding quarantine.
(push) (assert (= e #x00000004)) (assert (= p #x00000000)) (assert (distinct (reducer p e) #x00000004)) (check-sat) (pop)
(push) (assert (bvuge e #x00000100)) (assert (= (reducer p e) reject)) (assert (distinct (reducer p (bvand e #x000000ff)) reject)) (check-sat) (pop)
(push) (assert (= p #x00000005)) (assert (xor (refund p) (or (= p #x00000004) (= p #x00000005)))) (check-sat) (pop)
