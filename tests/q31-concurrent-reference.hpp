#pragma once
#include <cstdint>
#include <mutex>
#include <array>
extern "C" {
int bound_begin(int64_t,int64_t);
int bound_put(int64_t,int64_t,int64_t,int64_t);
int bound_seal(int64_t);
int bound_add(int64_t,int64_t,int64_t,int64_t,int64_t);
int64_t get_epoch(void),get_limit(void),get_count(void),get_high(void),get_low(void),bound_finish(void);
int covered(int64_t);
}
// One serialized host gateway to the existing single-instance C reference.
// Every access must use this gateway. No raw calls, cross-process sharing,
// crash durability, worker identity, or Wasm threads are supported.
class Q31Gateway final {
    inline static std::mutex mutex_;
public:
    struct Snapshot { int64_t epoch,limit,count,high,low,finished; std::array<bool,8> coverage; };
    static bool begin(int64_t e,int64_t n){std::lock_guard<std::mutex> l(mutex_);return bound_begin(e,n)!=0;}
    static bool put(int64_t e,int64_t i,int64_t x,int64_t y){std::lock_guard<std::mutex> l(mutex_);return bound_put(e,i,x,y)!=0;}
    static bool seal(int64_t e){std::lock_guard<std::mutex> l(mutex_);return bound_seal(e)!=0;}
    static bool add(int64_t e,int64_t start,int64_t n,int64_t h,int64_t r){
        std::lock_guard<std::mutex> l(mutex_);return bound_add(e,start,n,h,r)!=0;
    }
    // Bounded test projection; all fields observed under one lock.
    static Snapshot snapshot(){
        std::lock_guard<std::mutex> l(mutex_);
        Snapshot s{get_epoch(),get_limit(),get_count(),get_high(),get_low(),bound_finish(),{}};
        for(int64_t i=0;i<8;++i)s.coverage[static_cast<std::size_t>(i)]=covered(i)!=0;
        return s;
    }
};
