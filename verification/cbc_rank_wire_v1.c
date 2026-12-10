/* Fixed-buffer Wasm32 host-reference codec. Caller owns the memory and supplies
 * trusted expected identities. No proof authority or Atto source lowering. */
#include <stdint.h>
#define HEADER 140u
#define MAX_NODES 4097u
#define CAPACITY (HEADER+4u*MAX_NODES)
static uint8_t identity[128], wire[CAPACITY];
static uint32_t ranks[MAX_NODES];
static const uint8_t magic[8]={'C','B','C','R','A','N','K','1'};
uint32_t identity_ptr(void){return (uint32_t)(uintptr_t)identity;}
uint32_t wire_ptr(void){return (uint32_t)(uintptr_t)wire;}
uint32_t ranks_ptr(void){return (uint32_t)(uintptr_t)ranks;}
static void put(uint32_t p,uint32_t x){for(unsigned i=0;i<4;++i)wire[p+i]=(uint8_t)(x>>(24-8*i));}
static uint32_t get(uint32_t p){uint32_t x=0;for(unsigned i=0;i<4;++i)x=(x<<8)|wire[p+i];return x;}
static int valid(uint32_t x,uint32_t n){return x==UINT32_MAX||x<n;}
/* On rejection, do not modify the wire or ranks destination. */
int32_t encode_rank(uint32_t n){
    if(n>MAX_NODES)return -1;
    for(uint32_t i=0;i<n;++i)if(!valid(ranks[i],n))return -1;
    for(unsigned i=0;i<8;++i)wire[i]=magic[i];
    for(unsigned i=0;i<128;++i)wire[8+i]=identity[i];
    put(136,n);
    for(uint32_t i=0;i<n;++i)put(HEADER+4*i,ranks[i]);
    return (int32_t)(HEADER+4*n);
}
int32_t decode_rank(uint32_t n,uint32_t size){
    if(n>MAX_NODES||size!=HEADER+4*n)return -1;
    for(unsigned i=0;i<8;++i)if(wire[i]!=magic[i])return -1;
    for(unsigned i=0;i<128;++i)if(wire[8+i]!=identity[i])return -1;
    if(get(136)!=n)return -1;
    for(uint32_t i=0;i<n;++i)if(!valid(get(HEADER+4*i),n))return -1;
    for(uint32_t i=0;i<n;++i)ranks[i]=get(HEADER+4*i);
    return (int32_t)n;
}
