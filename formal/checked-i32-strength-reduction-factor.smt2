; Classify positive nonidentity power-of-two factors for checked strength reduction.
(set-logic QF_BV)
(declare-const f (_ BitVec 32))
(define-fun admitted () Bool (and (bvsge f (_ bv2 32)) (= (bvand f (bvsub f (_ bv1 32))) (_ bv0 32))))
(define-fun enumerated () Bool (or (= f (_ bv2 32)) (= f (_ bv4 32)) (= f (_ bv8 32)) (= f (_ bv16 32)) (= f (_ bv32 32)) (= f (_ bv64 32)) (= f (_ bv128 32)) (= f (_ bv256 32)) (= f (_ bv512 32)) (= f (_ bv1024 32)) (= f (_ bv2048 32)) (= f (_ bv4096 32)) (= f (_ bv8192 32)) (= f (_ bv16384 32)) (= f (_ bv32768 32)) (= f (_ bv65536 32)) (= f (_ bv131072 32)) (= f (_ bv262144 32)) (= f (_ bv524288 32)) (= f (_ bv1048576 32)) (= f (_ bv2097152 32)) (= f (_ bv4194304 32)) (= f (_ bv8388608 32)) (= f (_ bv16777216 32)) (= f (_ bv33554432 32)) (= f (_ bv67108864 32)) (= f (_ bv134217728 32)) (= f (_ bv268435456 32)) (= f (_ bv536870912 32)) (= f (_ bv1073741824 32))))
(push)(assert admitted)(assert (not enumerated))(check-sat)(pop)
(push)(assert enumerated)(assert (not admitted))(check-sat)(pop)
; Controls: dropping positivity or the nonidentity restriction is unsound.
(push)(assert (= f #x80000000))(assert (= (bvand f (bvsub f (_ bv1 32))) (_ bv0 32)))(assert (not admitted))(check-sat)(pop)
(push)(assert (= f (_ bv0 32)))(assert (= (bvand f (bvsub f (_ bv1 32))) (_ bv0 32)))(assert (not admitted))(check-sat)(pop)
(push)(assert (= f (_ bv1 32)))(assert (= (bvand f (bvsub f (_ bv1 32))) (_ bv0 32)))(assert (not admitted))(check-sat)(pop)
