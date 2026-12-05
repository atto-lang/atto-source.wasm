/* Test-only freestanding Wasm guest; not Atto compiler output. */
#include <stdint.h>
void write_lane(uint32_t base, uint32_t count, uint32_t stride,
                uint32_t offset, uint32_t value) {
    for (uint32_t i = 0; i < count; ++i) {
        volatile uint32_t *p = (volatile uint32_t *)(uintptr_t)(base + i * stride + offset);
        *p = value + i;
    }
}
