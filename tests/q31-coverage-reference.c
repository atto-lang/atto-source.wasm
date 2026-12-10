/* Trusted partition coverage reference; not a proof of input values or Atto lowering. */
#include <stdint.h>
#if !defined(__wasm__)
#include <inttypes.h>
#include <stdio.h>
#endif
#define B INT64_C(2147483648)
#define MAX_COUNT 65536
static uint64_t bits[MAX_COUNT/64];
static int64_t epoch,limit,count,high,low;
int64_t get_epoch(void){return epoch;}
int64_t get_limit(void){return limit;}
int64_t get_count(void){return count;}
int64_t get_high(void){return high;}
int64_t get_low(void){return low;}
int covered(int64_t i){return i>=0 && i<limit && ((bits[i/64]>>(i%64))&1u);}
int begin(int64_t e,int64_t n){
    if(e<=epoch || n<1 || n>MAX_COUNT || (epoch && count!=limit))return 0;
    for(unsigned i=0;i<MAX_COUNT/64;i++)bits[i]=0;
    epoch=e;limit=n;count=high=low=0;return 1;
}
int add(int64_t e,int64_t start,int64_t n,int64_t h,int64_t r){
    if(!epoch || e!=epoch || start<0 || start>=limit || n<1 || n>limit-start || n>limit-count)return 0;
    if(r<0 || r>=B || h< -n*(B-1) || h>n*B || (h==n*B && r!=0))return 0;
#ifndef MUTANT_OVERLAP
    for(int64_t i=start;i<start+n;i++)if(covered(i))return 0;
#endif
    for(int64_t i=start;i<start+n;i++)bits[i/64]|=UINT64_C(1)<<(i%64);
    int64_t raw=low+r,carry=raw>=B;
    high+=h+carry;low=raw-carry*B;count+=n;return 1;
}
int64_t finish(void){
    if(!epoch || count!=limit)return -INT64_C(9223372036854775807);
    int64_t v=high+(high<0 && low>0);
    return v< -B?-B:v>=B?B-1:v;
}
#if !defined(__wasm__)
int main(void){
    int op;int64_t e,s,n,h,r;
    while(scanf("%d %" SCNd64 " %" SCNd64 " %" SCNd64 " %" SCNd64 " %" SCNd64,&op,&e,&s,&n,&h,&r)==6){
        int ok=op==0?begin(e,n):op==1?add(e,s,n,h,r):covered(s);
        printf("%d %" PRId64 " %" PRId64 " %" PRId64 " %" PRId64 " %" PRId64 " %" PRId64 "\n",ok,epoch,limit,count,high,low,finish());
    }
    return ferror(stdin)?1:0;
}
#endif
