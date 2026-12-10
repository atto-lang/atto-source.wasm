#include "q31-concurrent-reference.hpp"
#include <atomic>
#include <condition_variable>
#include <cstdlib>
#include <iostream>
#include <thread>
#include <vector>
static void check(bool ok){if(!ok)std::abort();}
using G=Q31Gateway;
constexpr int64_t B=INT64_C(2147483648),BAD=-INT64_C(9223372036854775807);
static void verify(const G::Snapshot& s,int64_t e){
    check(s.epoch==e&&s.limit==8);
    int64_t count=0,total=0;
    for(int64_t i=0;i<8;++i)if(s.coverage[static_cast<std::size_t>(i)]){++count;total+=(i+1)*B/2;}
    for(unsigned i=0;i<8;i+=2)check(s.coverage[i]==s.coverage[i+1]);
    check(s.count==count&&s.high==total/B&&s.low==total%B);
    check(s.finished==(count==8?total/B:BAD));
}
int main(){
    unsigned admitted=0,duplicates=0,wrong=0,stale=0,reads=0;
    for(int64_t e=1;e<=64;++e){
        check(G::begin(e,8));
        for(int64_t i=0;i<8;++i)check(G::put(e,i,i+1,B/2));
        check(G::seal(e));check(!G::begin(e+1,8));
        std::mutex start_mutex;std::condition_variable cv;unsigned arrived=0;bool go=false;
        std::atomic<unsigned> wins[4]{},bad{0},old{0},snapshots{0};
        std::vector<std::thread> threads;
        for(unsigned t=0;t<8;++t)threads.emplace_back([&,t]{
            const int64_t i=2*(t/2),total=(2*i+3)*B/2,h=total/B,r=total%B;
            check(!G::add(e,i,2,h,r+1));++bad;
            check(!G::add(e-1,i,2,h,r));++old;
            {std::unique_lock<std::mutex> l(start_mutex);++arrived;cv.notify_all();cv.wait(l,[&]{return go;});}
            if(G::add(e,i,2,h,r))++wins[t/2];
            verify(G::snapshot(),e);++snapshots;
        });
        {std::unique_lock<std::mutex> l(start_mutex);cv.wait(l,[&]{return arrived==8;});go=true;}cv.notify_all();
        for(auto& thread:threads)thread.join();
        for(auto& w:wins)check(w==1);
        check(bad==8&&old==8&&snapshots==8);verify(G::snapshot(),e);
        check(G::snapshot().count==8);admitted+=4;duplicates+=4;wrong+=bad;stale+=old;reads+=snapshots;
        check(!G::add(e,0,2,1,B/2));check(!G::begin(e,8));
    }
    std::cout<<"Q31_CONCURRENT_PASS races=64 contenders=512 admitted="<<admitted<<" duplicates="<<duplicates<<" wrong="<<wrong<<" stale="<<stale<<" snapshots="<<reads<<"\n";
}
