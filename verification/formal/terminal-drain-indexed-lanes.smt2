; Abstract serialized indexed-lane refinement, not a concurrent runtime proof.
; A refund marker records entry to phase 4, not actual resource reclamation.
(set-logic QF_AUFBV)
(define-sort U () (_ BitVec 32))
(define-sort Phases () (Array U U))
(define-sort Marks () (Array U Bool))
(define-fun next ((p U) (e U)) U
  (ite (and (= p #x00000000) (= e #x00000000)) #x00000001
  (ite (and (= p #x00000001) (= e #x00000001)) #x00000002
  (ite (and (= p #x00000001) (= e #x00000002)) #x00000005
  (ite (and (= p #x00000002) (= e #x00000003)) #x00000003
  (ite (and (= p #x00000003) (= e #x00000004)) #x00000004
  (ite (and (= p #x00000003) (= e #x00000005)) #x00000005 p)))))))
(define-fun issued ((p U) (e U)) Bool
  (and (distinct p #x00000004) (= (next p e) #x00000004)))
(define-fun valid ((p U) (m Bool)) Bool
  (and (bvult p #x00000006) (= m (= p #x00000004))))
(define-fun advance ((a Phases) (i U) (e U)) Phases
  (store a i (next (select a i) e)))
(define-fun mark ((a Phases) (r Marks) (i U) (e U)) Marks
  (store r i (or (select r i) (issued (select a i) e))))
(declare-const a Phases)
(declare-const r Marks)
(declare-const i U)
(declare-const j U)
(declare-const e U)
(declare-const f U)
(define-fun a2 () Phases (advance a i e))
(define-fun r2 () Marks (mark a r i e))
; Base: all lanes initially open and unmarked.
(push) (assert (not (valid #x00000000 false))) (check-sat) (pop)
; Pointwise induction: selected lane and arbitrary observed lane initially valid.
(push) (assert (valid (select a i) (select r i)))
(assert (valid (select a j) (select r j)))
(assert (not (valid (select a2 j) (select r2 j)))) (check-sat) (pop)
; Frame condition for any distinct lane.
(push) (assert (distinct i j))
(assert (or (distinct (select a2 j) (select a j)) (distinct (select r2 j) (select r j)))) (check-sat) (pop)
; Rejected events are stuttering updates, including refund markers.
(push) (assert (= (select a2 i) (select a i)))
(assert (or (distinct a a2) (distinct r r2))) (check-sat) (pop)
; Only reclaiming + confirmation issues a refund marker.
(push) (assert (issued (select a i) e))
(assert (not (and (= (select a i) #x00000003) (= e #x00000004)))) (check-sat) (pop)
; Valid marked lanes cannot issue another refund marker.
(push) (assert (valid (select a i) (select r i))) (assert (select r i))
(assert (issued (select a i) e)) (check-sat) (pop)
; Operations on distinct lanes commute for the entire phase and marker arrays.
(push) (assert (distinct i j))
(assert (or (distinct (advance a2 j f) (advance (advance a j f) i e))
  (distinct (mark a2 r2 j f) (mark (advance a j f) (mark a r j f) i e)))) (check-sat) (pop)
; Two terminal phases absorb all later events without issuing a marker.
(push) (assert (or (= (select a i) #x00000004) (= (select a i) #x00000005)))
(assert (or (distinct (select a2 i) (select a i)) (issued (select a i) e))) (check-sat) (pop)
; Nonvacuity and negative controls.
(push) (assert (distinct i j)) (assert (= (select a i) #x00000003))
(assert (= e #x00000004)) (assert (not (select r i))) (assert (select r2 i)) (check-sat) (pop)
; Broadcast mutant modifies an unrelated open lane.
(push) (assert (distinct i j)) (assert (= (select a j) #x00000000)) (assert (= e #x00000000))
(assert (distinct (select (advance a2 j e) j) (select a2 j))) (check-sat) (pop)
; Incorrect quarantine-refund mutation violates the marker invariant.
(push) (assert (= (select a i) #x00000003)) (assert (= e #x00000005))
(assert (not (valid (select a2 i) true))) (check-sat) (pop)
