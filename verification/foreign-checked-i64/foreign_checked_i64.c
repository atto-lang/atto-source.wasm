/* Freestanding Wasm host reference, not Atto compiler lowering. */
#include <stdint.h>
static int64_t output;
void reset(int64_t value) { output = value; }
int64_t read_output(void) { return output; }
int combine(int64_t a, int64_t b) {
    int64_t p, v;
    if (a < INT64_MIN / 3 || a > INT64_MAX / 3) return 0;
    p = a * 3;
    if (b > 0 && p > INT64_MAX - b) return 0;
    if (b < 0 && p < INT64_MIN - b) return 0;
    v = p + b;
    output = v;
    return 1;
}
