/* Freestanding host-reference kernel, extracted from formal #38.
 * No Atto guest/compiler claim. Two pure exports recompute the same result. */
#include <stdint.h>
#include <limits.h>

enum status { OK, INEXACT, RANGE, INVALID };
struct result { enum status status; int64_t value; };
static struct result error(enum status s) { return (struct result){s, 0}; }
static uint64_t gcd(uint64_t a, uint64_t b) {
    while (b != 0) { uint64_t r = a % b; a = b; b = r; }
    return a;
}
static struct result convert(int64_t x, uint64_t n, uint64_t d) {
    if (!n || !d) return error(INVALID);
    /* Unsigned subtraction is defined even for INT64_MIN. */
    uint64_t mag = x < 0 ? UINT64_C(0) - (uint64_t)x : (uint64_t)x;
    uint64_t g = gcd(n, d); n /= g; d /= g;
    g = gcd(mag, d); mag /= g; d /= g;
#ifndef MUT_TRUNCATE
    if (d != 1) return error(INEXACT);
#endif
    uint64_t limit = x < 0 ? (UINT64_C(1) << 63) : (uint64_t)INT64_MAX;
#ifdef MUT_REJECT_MIN
    limit = (uint64_t)INT64_MAX;
#endif
#ifndef MUT_WRAP
    if (mag > limit / n) return error(RANGE);
#else
    (void)limit;
#endif
    uint64_t product = mag * n;
#ifdef MUT_TRUNCATE
    product /= d;
#endif
    if (x < 0 && product == (UINT64_C(1) << 63)) return (struct result){OK, INT64_MIN};
    /* Positive cast is representable on the admitted baseline path. */
    return (struct result){OK, x < 0 ? -(int64_t)product : (int64_t)product};
}
uint32_t rational_status(int64_t x, uint64_t n, uint64_t d) { return (uint32_t)convert(x,n,d).status; }
int64_t rational_value(int64_t x, uint64_t n, uint64_t d) { return convert(x,n,d).value; }
