/* HOST_REFERENCE_ONLY: actual freestanding Wasm32, four fixed numeric nodes.
 * No Atto source lowering or arbitrary graph equivalence claim. */
#include <stdint.h>

static int edge(uint32_t mask,unsigned u,unsigned v){return (mask>>(4*u+v))&1u;}
static unsigned get(uint32_t ranks,unsigned u){return (ranks>>(2*u))&3u;}

int rank_check(uint32_t mask,uint32_t ranks){
    if(mask>65535u||ranks>255u)return 0;
    for(unsigned u=0;u<4;++u)for(unsigned v=0;v<4;++v)
        if(edge(mask,u,v)&&get(ranks,u)<=get(ranks,v))return 0;
    return 1;
}

/* Synchronous longest-path relaxation. A path of four edges repeats a node. */
int rank_generate(uint32_t mask){
    if(mask>65535u)return -1;
    unsigned ranks[4]={0,0,0,0},next[4];
    for(unsigned pass=0;pass<4;++pass){
        int changed=0;
        for(unsigned u=0;u<4;++u){
            next[u]=0;
            for(unsigned v=0;v<4;++v)if(edge(mask,u,v)&&next[u]<ranks[v]+1)next[u]=ranks[v]+1;
            changed|=next[u]!=ranks[u];
        }
        if(!changed){
            unsigned packed=0;
            for(unsigned u=0;u<4;++u)packed|=ranks[u]<<(2*u);
            return rank_check(mask,packed)?(int)packed:-1;
        }
        for(unsigned u=0;u<4;++u)ranks[u]=next[u];
    }
    return -1;
}

/* Reuse requires a valid prior certificate and an independently acyclic new graph. */
int rank_reuse(uint32_t old,uint32_t current,uint32_t ranks){
    if(!rank_check(old,ranks)||rank_generate(current)<0)return -1;
    uint32_t added=current&~old;
    if(!rank_check(added,ranks))return -1;
    int count=0;
    while(added){added&=added-1;++count;}
    return count;
}
