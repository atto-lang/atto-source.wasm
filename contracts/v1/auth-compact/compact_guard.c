#include <stdint.h>
// flags: authenticated, base matches, state validated, pinned target, identical state
int compact_ok(uint64_t base,uint64_t target,uint64_t count,uint64_t capacity,unsigned flags) {
    return flags<=31 && (flags&15)==15 && target>=base && count<=capacity && (target>base || (flags&16));
}
