/* Fixed-size trusted host scratch ABI. No raw guest pointer admission. */
#include <stdint.h>
static uint8_t digest[32];
uint32_t shard_buffer(void) { return (uint32_t)(uintptr_t)digest; }
int32_t shard_index_v1(uint32_t length, uint32_t count) {
    if (length != 32 || count == 0 || count > INT32_MAX) return -1;
    uint64_t r = 0;
    for (uint32_t i = 0; i < 32; ++i) r = (r * 256 + digest[i]) % count;
    return (int32_t)r;
}
