; Trusted synchronous one-shot byte promotion, abstract transition only.
; No JS refinement, guest lowering, GC or concurrency claim.
(set-logic QF_LIA)
(declare-const budget Int)
(declare-const used Int)
(declare-const size Int)
(declare-const slots Int)
(declare-const capacity Int)
(declare-const open Bool)
(declare-const source Bool)
(declare-const issue_available Bool)
(assert (and (<= 1 budget) (<= budget 9007199254740991)
             (<= 0 used) (<= used budget) (<= 1 size)
             (<= size 9007199254740991) (<= 1 capacity)
             (<= 0 slots) (<= slots capacity)))
(assert (=> issue_available (< slots capacity)))
(define-fun admit () Bool (and open source issue_available (<= size (- budget used))))
(define-fun used_next () Int (ite admit (+ used size) used))
(define-fun slots_next () Int (ite admit (+ slots 1) slots))
(define-fun source_next () Bool (and source (not admit)))
; Bounds preserved, including JS exact-integer budget.
(push) (assert (or (< used_next 0) (> used_next budget))) (check-sat) (pop)
(push) (assert (or (< slots_next 0) (> slots_next capacity))) (check-sat) (pop)
; Denial preserves all modeled state.
(push) (assert (not admit)) (assert (or (distinct used used_next) (distinct slots slots_next) (distinct source source_next))) (check-sat) (pop)
; Success consumes exactly one token and charges exactly its bytes.
(push) (assert admit) (assert (or source_next (distinct (- used_next used) size) (distinct (- slots_next slots) 1))) (check-sat) (pop)
; Retry with a consumed token cannot be admitted, even into a different heap.
(push) (assert admit) (assert source_next) (check-sat) (pop)
; Closed destination cannot consume a token.
(push) (assert (not open)) (assert source) (assert (not source_next)) (check-sat) (pop)
; Nonvacuity: successful transfer at the exact budget boundary.
(push) (assert open) (assert source) (assert issue_available) (assert (= size (- budget used))) (assert admit) (check-sat) (pop)
; Nonvacuity: denied transfer with free slots but exhausted byte budget.
(push) (assert open) (assert source) (assert issue_available) (assert (= used budget)) (assert (not admit)) (assert source_next) (check-sat) (pop)
; Mutation control: omitting the budget guard allows oversubscription.
(push) (assert open) (assert source) (assert issue_available) (assert (> (+ used size) budget)) (check-sat) (pop)
