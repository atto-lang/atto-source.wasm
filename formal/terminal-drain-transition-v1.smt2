; Mathematical contract for the C reducer; not a verified C translation.
(set-logic QF_BV)
(declare-const p (_ BitVec 32))
(declare-const e (_ BitVec 32))
(define-fun next () (_ BitVec 32)
  (ite (and (= p #x00000000) (= e #x00000000)) #x00000001
  (ite (and (= p #x00000001) (= e #x00000001)) #x00000002
  (ite (and (= p #x00000001) (= e #x00000002)) #x00000005
  (ite (and (= p #x00000002) (= e #x00000003)) #x00000003
  (ite (and (= p #x00000003) (= e #x00000004)) #x00000004
  (ite (and (= p #x00000003) (= e #x00000005)) #x00000005 #xffffffff)))))))
(define-fun accepted () Bool (distinct next #xffffffff))
(define-fun refund () Bool (= p #x00000004))
; Every accepted edge strictly increases phase and stays within 0..5.
(push)
(assert (and accepted (not (and (bvult p next) (bvule next #x00000005)))))
(check-sat)
(pop)
; Invalid/out-of-domain phase or event cannot be accepted.
(push)
(assert (and accepted (or (bvugt p #x00000003) (bvugt e #x00000005))))
(check-sat)
(pop)
; Neither terminal phase has a successor.
(push)
(assert (and (or (= p #x00000004) (= p #x00000005)) accepted))
(check-sat)
(pop)
; Only the exact confirmed phase permits refund, never quarantine.
(push)
(assert (and refund (distinct p #x00000004)))
(check-sat)
(pop)
; Only the explicit confirmation edge enters phase 4.
(push)
(assert (and (= next #x00000004) (not (and (= p #x00000003) (= e #x00000004)))))
(check-sat)
(pop)
; Positive witnesses for confirmation, quarantine, invalid-domain rejection.
(push)
(assert (and (= p #x00000003) (= e #x00000004) (= next #x00000004)))
(check-sat)
(pop)
(push)
(assert (and (= p #x00000001) (= e #x00000002) (= next #x00000005)))
(check-sat)
(pop)
(push)
(assert (and (= p #xffffffff) (not accepted) (not refund)))
(check-sat)
(pop)
; Mutant admitting a terminal self-loop violates strict progress.
(push)
(assert (and (= p #x00000004) (= e #x00000000) (not (bvult p p))))
(check-sat)
(pop)
; Mutant refunding quarantine disagrees with the specified predicate.
(push)
(assert (and (= p #x00000005) (not refund)))
(check-sat)
(pop)
