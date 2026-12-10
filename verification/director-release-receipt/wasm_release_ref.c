/* Freestanding host reference only, not the Atto Wasm compiler or runtime. */
#include <stdint.h>
enum Phase { NONE, RESERVING, STAGED, DISCARDING, CLOSED };
enum State { FRESH, OWNED, CLEANUP, RELEASED, PUBLISHED };
static unsigned phase, state, fault, physical, visible;
void reset(void) { phase=NONE; state=FRESH; fault=physical=visible=0; }
unsigned snapshot(void) { return phase | (state<<3) | (fault<<6) | (physical<<7) | (visible<<8); }
/* No callback, allocation, or host import in a transition. */
unsigned step(unsigned op) {
    switch(op) {
        case 0: if(phase!=NONE)return 0; phase=RESERVING; return 1;
        case 1: if(phase!=RESERVING || state!=FRESH)return 0; phase=STAGED;state=OWNED;return 1;
        case 2: if(phase!=RESERVING)return 0;phase=CLOSED;return 1;
        case 3: if(phase!=STAGED || state!=OWNED)return 0;phase=DISCARDING;state=CLEANUP;return 1;
        case 4: if(state==PUBLISHED)return 0;if(state!=RELEASED)state=CLEANUP;return 1;
        case 5: if(state!=CLEANUP || fault)return 0; physical=1;state=RELEASED;return 1;
        case 6: if(state!=CLEANUP || fault)return 0;fault=1;return 1;
        case 7: if((phase!=STAGED && phase!=DISCARDING)||state!=RELEASED)return 0;phase=CLOSED;return 1;
        case 8: if(phase!=DISCARDING || state!=RELEASED)return 0;phase=CLOSED;return 1;
        case 9: if(phase!=STAGED || state!=OWNED)return 0;phase=CLOSED;state=PUBLISHED;visible=1;return 1;
        case 10: /* wrong episode */ return 0;
        case 11: /* unrelated reservation receipt */ return 0;
        case 12: /* stale publication CAS */ return 0;
        default: return 0;
    }
}
