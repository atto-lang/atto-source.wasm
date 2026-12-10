/* Single-instance trusted immutable input snapshot, not a compiler lowering.
 * Link with q31-coverage-reference.c. The host must not mutate linear memory
 * or invoke the underlying unbound coverage API. No worker authentication. */
#include <stdint.h>
#if !defined(__wasm__)
#include <inttypes.h>
#include <stdio.h>
#endif
#define RADIX INT64_C(2147483648)
#define MAX_INPUT 65536
int begin(int64_t e,int64_t n);
int add(int64_t e,int64_t start,int64_t n,int64_t h,int64_t r);
int covered(int64_t i);
int64_t get_epoch(void),get_limit(void),get_count(void),get_high(void),get_low(void),finish(void);
static int32_t xs[MAX_INPUT],ys[MAX_INPUT];
static int64_t loaded;
static int sealed;
int64_t bound_loaded(void){return loaded;}
int bound_sealed(void){return sealed;}
int bound_begin(int64_t e,int64_t n){
    if(!begin(e,n))return 0;
    loaded=0;sealed=0;return 1;
}
int bound_put(int64_t e,int64_t index,int64_t x,int64_t y){
    if(!e || e!=get_epoch() || sealed || index!=loaded || loaded>=get_limit() ||
       x<INT32_MIN || x>INT32_MAX || y<INT32_MIN || y>INT32_MAX)return 0;
    xs[loaded]=(int32_t)x;ys[loaded]=(int32_t)y;++loaded;return 1;
}
int bound_seal(int64_t e){
    if(!e || e!=get_epoch() || sealed || loaded!=get_limit())return 0;
    sealed=1;return 1;
}
int bound_add(int64_t e,int64_t start,int64_t n,int64_t h,int64_t r){
    if(!sealed || e!=get_epoch() || start<0 || start>=loaded || n<1 || n>loaded-start)return 0;
    int64_t eh=0,er=0;
    for(int64_t i=start;i<start+n;++i){
        if(covered(i))return 0;
        const int64_t p=(int64_t)xs[i]*ys[i],raw=er+p%RADIX;
        const int64_t carry=raw<0?-1:raw>=RADIX?1:0;
        eh+=p/RADIX+carry;er=raw-carry*RADIX;
    }
#ifndef MUTANT_UNBOUND_RESULT
    if(h!=eh || r!=er)return 0;
#else
    (void)eh;(void)er;
#endif
    return add(e,start,n,h,r);
}
int64_t bound_finish(void){return sealed?finish():-INT64_C(9223372036854775807);}
#if !defined(__wasm__)
int main(void){
    int op;int64_t e,i,n,h,r;
    while(scanf("%d %" SCNd64 " %" SCNd64 " %" SCNd64 " %" SCNd64 " %" SCNd64,&op,&e,&i,&n,&h,&r)==6){
        int ok=op==0?bound_begin(e,n):op==1?bound_put(e,i,h,r):op==2?bound_seal(e):op==3?bound_add(e,i,n,h,r):covered(i);
        printf("%d %" PRId64 " %" PRId64 " %" PRId64 " %d %" PRId64 " %" PRId64 " %" PRId64 " %" PRId64 "\n",ok,get_epoch(),get_limit(),bound_loaded(),bound_sealed(),get_count(),get_high(),get_low(),bound_finish());
    }
    return ferror(stdin)?1:0;
}
#endif
