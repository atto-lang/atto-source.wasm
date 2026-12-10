/* Bounded Wasm32 logical reference for synchronous prefix cleanup.
 * One abstract unit per object; no physical allocation or guest ABI claim. */
#include <stdint.h>
static uint32_t result[16];
uint32_t get_result(uint32_t i){return i<16?result[i]:UINT32_MAX;}
int32_t simulate(uint32_t n,uint32_t fail,uint32_t mode,uint32_t debt){
    if(n<1||n>8||fail>n||mode>4||debt>13)return -1;
    for(uint32_t i=0;i<16;++i)result[i]=0;
    uint32_t used=debt,cap=debt+n-(mode==1),slots=mode==3?3:1;
    uint32_t live=0,remaining=0;
    if(n>cap-used||slots==3){result[6]=used;return 0;}
    used+=n;++slots;++result[0];
    if(mode==2){used-=n;result[6]=used;return 0;}
    for(uint32_t i=0;i<n;++i){
        ++result[1];
        if(i==fail){result[5]=1;break;}
        live|=1u<<i;++remaining;++result[2];
    }
    if(mode==4&&remaining==n)result[5]=1;
    while(remaining){
        uint32_t i=remaining-1;
        if(!(live&(1u<<i))||used!=debt+n)return -2;
        result[7+result[3]++]=i;
        live&=~(1u<<i);--remaining;
    }
    if(live||used!=debt+n)return -2;
    ++result[4]; // abstract backing release
    used-=n;--slots;
    if(slots!=1||used!=debt)return -2;
    result[6]=used;
    return 0;
}
