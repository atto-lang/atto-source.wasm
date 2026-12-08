; Logical Wasm page accounting, one actor plus independent peer charges.
; Scrub/drop completion is trusted; no OS/GC reclamation or weak-memory proof.
(set-logic QF_LIA)
(declare-const root Bool)
(declare-const closed Bool)
(declare-const stacks Int)
(declare-const pins Int)
(declare-const pr Int)
(declare-const ps Int)
(declare-const cr Int)
(declare-const cs Int)
(declare-const slots Int)
(declare-const peerSlots Int)
(declare-const op Int) ; start stack, finish stack, pin, unpin, retire, finish retirement
(declare-const allocated Bool) ; successful staged backing allocation
(define-fun nr ((r Bool)) Int (+ pr (ite r 2 0)))
(define-fun ns ((s Int)) Int (+ ps s))
(define-fun usedSlots ((r Bool) (s Int)) Int (+ peerSlots (ite r 1 0) s))
(define-fun inv ((r Bool) (s Int) (p Int) (c Bool)) Bool
 (and (<= 0 s) (<= s 8) (<= 0 p) (<= p 4096) (=> (not r) (and c (= s 0) (= p 0)))
      (<= (nr r) cr) (<= (ns s) cs) (<= (usedSlots r s) slots)))
(assert (and (<= 0 pr) (<= 0 ps) (<= 0 peerSlots) (<= cr 18446744073709551615) (<= cs 18446744073709551615)
 (<= 1 slots) (<= slots 65536) (<= 0 op) (<= op 5) (inv root stacks pins closed)))
(define-fun start () Bool (and (= op 0) root (not closed) (< stacks 8) (< (ns stacks) cs) (< (usedSlots root stacks) slots) allocated))
(define-fun finish () Bool (and (= op 1) root (not closed) (> stacks 0)))
(define-fun pin () Bool (and (= op 2) root (not closed) (< pins 4096)))
(define-fun unpin () Bool (and (= op 3) (> pins 0)))
(define-fun retire () Bool (and (= op 4) root (not closed)))
(define-fun drain () Bool (and (= op 5) root closed (= pins 0)))
(define-fun rr () Bool (and root (not drain)))
(define-fun ss () Int (ite drain 0 (+ stacks (ite start 1 (ite finish (- 1) 0)))))
(define-fun pp () Int (+ pins (ite pin 1 (ite unpin (- 1) 0))))
(define-fun cc () Bool (or closed retire))
; Induction preserves both caps and slot occupancy.
(push)(assert (not (inv rr ss pp cc)))(check-sat)(pop)
; Allocation failure cannot change the accounting.
(push)(assert (= op 0))(assert (not allocated))(assert (or (distinct rr root) (distinct ss stacks) (distinct pp pins) (distinct cc closed)))(check-sat)(pop)
; Pending pins forbid retirement refund.
(push)(assert closed)(assert (> pins 0))(assert (or (distinct rr root) (distinct ss stacks)))(check-sat)(pop)
; Completed retirement releases exactly this actor's charges, not peers.
(push)(assert drain)(assert (or (distinct (nr rr) pr) (distinct (ns ss) ps) (distinct (usedSlots rr ss) peerSlots)))(check-sat)(pop)
; Closed is monotone, excludes new stacks and pins.
(push)(assert closed)(assert (or (not cc) start pin))(check-sat)(pop)
; Incorrect early drain is feasible with outstanding pins.
(push)(assert closed)(assert root)(assert (> pins 0))(assert (not (inv false 0 pins true)))(check-sat)(pop)
; Ignoring slot capacity would admit a stack when slots are exhausted.
(push)(assert (= op 0))(assert root)(assert (not closed))(assert (< stacks 8))(assert (< (ns stacks) cs))(assert allocated)(assert (= (usedSlots root stacks) slots))(assert (not start))(check-sat)(pop)
; Valid retirement of all eight stacks with peer debt.
(push)(assert drain)(assert (= stacks 8))(assert (> ps 0))(check-sat)(pop)
