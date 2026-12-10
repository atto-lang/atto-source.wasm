/* Bounded Q31 limb arithmetic reference; not Atto-generated code. */
#include <stdint.h>
#define B INT64_C(2147483648)
static int64_t h, r;
static uint32_t count;
void q31_reset(void) { h=0; r=0; count=0; }
int64_t q31_high(void) { return h; }
int64_t q31_low(void) { return r; }
uint32_t q31_count(void) { return count; }
int q31_step(int32_t x, int32_t y) {
    if (count==65536u) return 0;
    int64_t p=(int64_t)x*y;
    int64_t raw=r+p%B;
    int64_t carry=raw<0 ? -1 : raw>=B ? 1 : 0;
#ifndef MUTANT_MISSING_CARRY
    h+=p/B+carry;
#else
    h+=p/B;
#endif
    r=raw-carry*B;
    ++count;
    return 1;
}
int64_t q31_finish(void) {
    if (!count) return -INT64_C(9223372036854775807);
#ifndef MUTANT_FLOOR_FINISH
    int64_t v=h+(h<0 && r>0);
#else
    int64_t v=h;
#endif
    return v < -B ? -B : v >= B ? B-1 : v;
}
