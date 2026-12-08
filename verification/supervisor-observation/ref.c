/* Host/wasm scalar reference; not an Atto compiler or runtime adapter. */
#include <stdint.h>
int admit(int auth, int identity, int current, int report, uint64_t previous, uint64_t sequence) {
    if (auth != 1 || identity != 1 || sequence == 0) return 0;
    if (previous == sequence && current == report && current >= 2 && current <= 4) return 2;
    if (sequence <= previous) return 0;
    if ((current == 1 && report >= 2 && report <= 4) || (current == 2 && report >= 3 && report <= 4)) return 1;
    return 0;
}
