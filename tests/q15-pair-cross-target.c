/* Cross-target reference, not Atto-generated code. */
#include <stdint.h>
#if defined(__wasm__)
#include <wasm_simd128.h>
#else
#include <emmintrin.h>
#include <stdio.h>
#endif

static int64_t widen(int32_t x) {
#ifdef MUTANT_NAIVE_SIGN_EXTEND
    return (int64_t)x;
#else
    return x == INT32_MIN ? INT64_C(2147483648) : (int64_t)x;
#endif
}
static unsigned block(const int16_t a[8], const int16_t b[8]) {
    int32_t lanes[4];
#if defined(__wasm__)
    wasm_v128_store(lanes, wasm_i32x4_dot_i16x8(wasm_v128_load(a), wasm_v128_load(b)));
#else
    _mm_storeu_si128((__m128i_u *)lanes, _mm_madd_epi16(
        _mm_loadu_si128((const __m128i_u *)a), _mm_loadu_si128((const __m128i_u *)b)));
#endif
    int64_t sum = 0, ref = 0;
    for (unsigned k=0;k<4;k++) {
        int64_t expected = (int64_t)a[2*k]*b[2*k]+(int64_t)a[2*k+1]*b[2*k+1];
        if (widen(lanes[k]) != expected) return 0;
        sum += widen(lanes[k]); ref += expected;
    }
    return sum == ref ? 5 : 0;
}
static int16_t next(uint32_t *s) {
    *s ^= *s << 13; *s ^= *s >> 17; *s ^= *s << 5;
    return (int16_t)((int32_t)(*s & 65535)-32768);
}
uint32_t run_q15_pair_parity(void) {
    const int16_t ends[] = {-32768,-32767,-1,0,1,32766,32767};
    int16_t a[8], b[8]; uint32_t checks = 0, state = UINT32_C(0x91db0251);
    for (unsigned i=0;i<7;i++) for (unsigned j=0;j<7;j++)
    for (unsigned k=0;k<7;k++) for (unsigned l=0;l<7;l++) {
        for (unsigned p=0;p<8;p+=2) { a[p]=ends[i]; b[p]=ends[j]; a[p+1]=ends[k]; b[p+1]=ends[l]; }
        unsigned n=block(a,b); if (!n) return 0; checks+=n;
    }
    for (unsigned q=0;q<65536;q++) {
        for (unsigned i=0;i<8;i++) { a[i]=next(&state); b[i]=next(&state); }
        if (q%16==0) a[0]=a[1]=b[0]=b[1]=-32768;
        unsigned n=block(a,b); if (!n) return 0; checks+=n;
    }
    return checks;
}
#if !defined(__wasm__)
int main(void) { uint32_t n=run_q15_pair_parity(); printf("%u\n", (unsigned)n); return n==339685u ? 0 : 1; }
#endif
