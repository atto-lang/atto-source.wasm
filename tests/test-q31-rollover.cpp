#include "q31-concurrent-reference.hpp"
#include <atomic>
#include <condition_variable>
#include <iostream>
#include <thread>
using G=Q31Gateway;
constexpr int64_t B=INT64_C(2147483648),BAD=-INT64_C(9223372036854775807);
static void check(bool ok){if(!ok)std::abort();}
struct Gate {
    std::mutex m; std::condition_variable cv; unsigned n=0; bool go=false;
    void wait(){std::unique_lock<std::mutex> l(m);++n;cv.notify_all();cv.wait(l,[&]{return go;});}
    void release(unsigned expected){std::unique_lock<std::mutex> l(m);cv.wait(l,[&]{return n==expected;});go=true;cv.notify_all();}
};
static void valid(const G::Snapshot& s,int64_t e){
    check(s.limit==2 && (s.epoch==e||s.epoch==e+1));
    check(s.low==0 && s.count>=0 && s.count<=2);
    for(unsigned i=2;i<8;++i)check(!s.coverage[i]);
    check(s.count==int(s.coverage[0])+int(s.coverage[1]));
    const int64_t total=s.epoch==e?2*s.coverage[0]+3*s.coverage[1]:4*s.coverage[0]+5*s.coverage[1];
    check(s.high==total);check(s.finished==(s.count==2?total:BAD));
}
int main(){
    const std::vector<std::pair<int32_t,int32_t>> old{{4,B/2},{6,B/2}}, next{{8,B/2},{10,B/2}}, empty;
    unsigned rollovers=0,early=0,retries=0,stale=0,snapshots=0;
    for(int64_t e=1;e<=127;e+=2){
        check(G::install(e,old));check(!G::install(e+1,empty));check(G::add(e,0,1,2,0));
        check(!G::install(e+1,next));++early;
        Gate gate;std::atomic<unsigned> wins{0};
        std::thread finish([&]{gate.wait();check(G::add(e,1,1,3,0));valid(G::snapshot(),e);});
        std::thread a([&]{gate.wait();if(G::install(e+1,next))++wins;valid(G::snapshot(),e);});
        std::thread b([&]{gate.wait();if(G::install(e+1,next))++wins;valid(G::snapshot(),e);});
        gate.release(3);finish.join();a.join();b.join();snapshots+=3;
        check(wins<=1);if(!wins){check(G::install(e+1,next));++retries;}++rollovers;
        check(!G::install(e+1,old));check(!G::install(e,old));
        auto s=G::snapshot();check(s.epoch==e+1&&s.count==0);valid(s,e);
        Gate gate2;
        std::thread fresh([&]{gate2.wait();check(G::add(e+1,0,1,4,0));valid(G::snapshot(),e);check(G::add(e+1,1,1,5,0));valid(G::snapshot(),e);});
        std::thread late([&]{gate2.wait();check(!G::add(e,0,1,2,0));check(!G::add(e,1,1,3,0));check(!G::put(e,0,0,0));check(!G::seal(e));valid(G::snapshot(),e);});
        gate2.release(2);fresh.join();late.join();stale+=4;snapshots+=3;
        s=G::snapshot();valid(s,e);check(s.epoch==e+1&&s.count==2&&s.finished==9);
    }
    std::cout<<"Q31_ROLLOVER_PASS races=128 rollovers="<<rollovers<<" early_denials="<<early<<" retries="<<retries<<" stale_denials="<<stale<<" snapshots="<<snapshots<<"\n";
}
