#include <stdint.h>
/* Independent reference: fixed storage, no Atto compiler or runtime. */
static int64_t keys[64];
__attribute__((export_name("set_key")))
int set_key(int32_t i,int64_t key){if(i<0||i>=64)return 0;keys[i]=key;return 1;}
__attribute__((export_name("validate")))
int validate(int32_t n){if(n<1||n>64)return 0;for(int32_t i=0;i<n;i++)for(int32_t j=0;j<i;j++)if(keys[i]==keys[j])return 0;return 1;}
__attribute__((export_name("choose")))
int64_t choose(int64_t k,int64_t fallback,int32_t n){if(!validate(n))return fallback;for(int32_t i=0;i<n;i++)if(keys[i]==k)return k;return fallback;}
