#include <stdint.h>
// Standalone C reference, not Atto generated. No heap, imports or runtime.
// Return -1 for rejected operands; otherwise exact nonnegative remainder.
__attribute__((export_name("remainder")))
int64_t remainder(int64_t k, int64_t n) {
    if (k < 0 || n < 1 || n > 65536) return -1;
    uint64_t u=(uint64_t)k, d=(uint64_t)n, r=0;
    for (unsigned i=63; i!=0; --i) {
        uint64_t t=(r<<1)|((u>>(i-1))&1u);
        r=t>=d?t-d:t;
    }
    return (int64_t)r;
}
__attribute__((export_name("sample")))
int sample(int64_t k,int64_t n) { return remainder(k,n)==0; }
