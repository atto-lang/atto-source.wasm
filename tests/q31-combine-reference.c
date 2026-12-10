/* Exact bounded Q31 partition combine reference, not Atto compiler output. */
#include <stdint.h>
#if !defined(__wasm__)
#include <inttypes.h>
#include <stdio.h>
#endif
#define B INT64_C(2147483648)
static int64_t high,low,count;
static int valid(int64_t h,int64_t r,int64_t n){
    if(n<0 || n>65536 || r<0 || r>=B)return 0;
    return h>=-n*(B-1) && h<=n*B && (h<n*B || r==0);
}
void reset(void){high=low=count=0;}
int64_t get_high(void){return high;}
int64_t get_low(void){return low;}
int64_t get_count(void){return count;}
int combine(int64_t h,int64_t r,int64_t n){
    if(!valid(h,r,n) || n>65536-count)return 0;
    int64_t raw=low+r,carry=raw>=B;
#ifdef MUTANT_NO_CARRY
    high+=h;
#else
    high+=h+carry;
#endif
    low=raw-carry*B;
    count+=n;
    return 1;
}
int64_t finish(void){
    if(!count)return -INT64_C(9223372036854775807);
    int64_t v=high+(high<0 && low>0);
    return v < -B ? -B : v>=B ? B-1 : v;
}
#if !defined(__wasm__)
int main(void){
    int64_t h,r,n;
    while(scanf("%" SCNd64 " %" SCNd64 " %" SCNd64,&h,&r,&n)==3){
        int ok;
        if(n==-2){reset();ok=1;}else ok=combine(h,r,n);
        printf("%d %" PRId64 " %" PRId64 " %" PRId64 " %" PRId64 "\n",ok,high,low,count,finish());
    }
    return ferror(stdin)?1:0;
}
#endif
