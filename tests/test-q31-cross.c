/* Independent native wide-integer oracle for the Q31 reference. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#define B INT64_C(2147483648)
void q31_reset(void);
int q31_step(int32_t,int32_t);
int64_t q31_high(void),q31_low(void),q31_finish(void);
uint32_t q31_count(void);
static __int128 total;
static uint32_t n,checks,state=UINT32_C(0x91db0251);
static void check(int yes){++checks;if(!yes){fprintf(stderr,"FAIL check=%u\n",checks);exit(1);}}
static void reset(void){q31_reset();total=0;n=0;check(q31_finish()==-INT64_C(9223372036854775807));}
static void step(int32_t x,int32_t y){
    check(q31_step(x,y)==1);total+=(__int128)x*y;++n;
    __int128 r=total%B;if(r<0)r+=B;
    __int128 h=(total-r)/B,f=total/B;
    check(q31_high()==h);check(q31_low()==r);check(q31_count()==n);
    check(q31_finish()==(f< -B?-B:f>=B?B-1:f));
}
static int32_t rnd(void){state^=state<<13;state^=state>>17;state^=state<<5;return (int32_t)((int64_t)state-B);}
int main(void){
    const int32_t ends[]={INT32_MIN,INT32_MIN+1,-1,0,1,INT32_MAX-1,INT32_MAX};
    for(unsigned x=0;x<7;++x)for(unsigned y=0;y<7;++y){reset();step(ends[x],ends[y]);}
    for(unsigned mode=0;mode<4;++mode){
        reset();for(unsigned i=0;i<65536;++i){
            int32_t x=INT32_MIN,y=INT32_MIN;
            if(mode==1||(mode==2&&i%2))y=INT32_MAX;
            if(mode==3){x=rnd();y=rnd();}
            step(x,y);
        }
        int64_t h=q31_high(),r=q31_low(),f=q31_finish();uint32_t count=q31_count();
        check(q31_step(1,1)==0);check(h==q31_high()&&r==q31_low()&&f==q31_finish()&&count==q31_count());
    }
    printf("Q31_PASS checks=%u\n",checks);return 0;
}
