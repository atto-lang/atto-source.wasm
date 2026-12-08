; Sequential trusted host abstraction of transactional byte promotion.
; No JS engine OOM, worker interleavings or compiler lowering claim.
(set-logic QF_LIA)
(declare-const live Bool)
(declare-const open Bool)
(declare-const issue-cap Bool)
(declare-const staged Bool)
(declare-const len Int)
(declare-const used Int)
(declare-const budget Int)
(declare-const slots Int)
(declare-const cap Int)
(assert (and (<= 0 used) (<= used budget) (< 0 budget) (<= 0 slots) (<= slots cap) (< 0 cap)))
(assert (=> issue-cap (< slots cap)))
(define-fun admitted () Bool (and live open issue-cap staged (> len 0) (<= len (- budget used))))
(define-fun live1 () Bool (and live (not admitted)))
(define-fun used1 () Int (ite admitted (+ used len) used))
(define-fun slots1 () Int (ite admitted (+ slots 1) slots))
; Failed transaction leaves authority and resource accounting unchanged.
(push) (assert (and (not admitted) (or (distinct live1 live) (distinct used1 used) (distinct slots1 slots)))) (check-sat) (pop)
; Successful transaction consumes exactly one source and publishes one slot.
(push) (assert (and admitted (or live1 (distinct used1 (+ used len)) (distinct slots1 (+ slots 1))))) (check-sat) (pop)
; No over-budget or over-capacity committed state.
(push) (assert (or (< used1 0) (> used1 budget) (< slots1 0) (> slots1 cap))) (check-sat) (pop)
; A second promotion cannot use a consumed token, even in another table.
(declare-const other-ready Bool)
(push) (assert (and admitted live1 other-ready)) (check-sat) (pop)
; Closed, unstageable, or exhausted destination never commits.
(push) (assert (and admitted (or (not open) (not issue-cap) (not staged)))) (check-sat) (pop)
; Retained source is retryable following a denial (new destination has room).
(push) (assert (and live (not admitted) (not live1))) (check-sat) (pop)
; SAT controls: actual commit, full denial, closed denial, staging failure.
(push) (assert admitted) (check-sat) (pop)
(push) (assert (and live open staged (= slots cap) (> len 0) (<= len (- budget used)) (not admitted) live1)) (check-sat) (pop)
(push) (assert (and live (not open) issue-cap staged (> len 0) (<= len (- budget used)) (not admitted) live1)) (check-sat) (pop)
(push) (assert (and live open issue-cap (not staged) (> len 0) (<= len (- budget used)) (not admitted) live1)) (check-sat) (pop)
