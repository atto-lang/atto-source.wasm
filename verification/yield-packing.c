/* HOST_REFERENCE_WASM: scalar packing only, not attoc or runtime handles. */
typedef unsigned u32;
typedef unsigned long long u64;
static u64 frame[18], locals[16];
__attribute__((export_name("frame_ptr"))) u32 frame_ptr(void){return (u32)(unsigned long)frame;}
__attribute__((export_name("local_ptr"))) u32 local_ptr(void){return (u32)(unsigned long)locals;}
static u32 count(u32 m){u32 n=0;for(u32 i=0;i<16;i++)n+=(m>>i)&1u;return n;}
static int valid(u32 mask,u32 cap){return mask<=65535u&&cap<=16u&&count(mask)<=cap;}
__attribute__((export_name("save"))) int save(u32 mask,u32 cap){
    if(!valid(mask,cap))return 0;
    u32 k=0;
    for(u32 i=0;i<16;i++)if(mask&(1u<<i))frame[1+k++]=locals[i];
    while(k<cap)frame[1+k++]=0;
    return 1;
}
__attribute__((export_name("restore"))) int restore(u32 mask,u32 cap){
    if(!valid(mask,cap))return 0;
    u32 k=0;
    for(u32 i=0;i<16;i++)locals[i]=(mask&(1u<<i))?frame[1+k++]:0;
    return 1;
}
