/* Host-only WebAssembly admission reference; not Atto compiler output. */
#include <stdint.h>

/* Identity fields are nonzero abstract identifiers, not full wire UUIDs. */
int admit(int auth, uint64_t process, uint64_t boot, uint64_t receipt, uint64_t key,
          uint64_t p, uint64_t b, uint64_t r, uint64_t k,
          int current, int report, uint64_t previous, uint64_t sequence) {
    if (auth != 1 || !process || !boot || !receipt || !key ||
        process != p || boot != b || receipt != r || key != k ||
        sequence <= previous) return 0;
    return (current == 1 && (report == 2 || report == 3 || report == 4)) ||
           (current == 2 && (report == 3 || report == 4));
}
