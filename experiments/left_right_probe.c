/* HOST-ONLY scalar Wasm probe. Fixed slots, externally serialized writer,
 * sequentially consistent atomics, no scheduler or guest compiler integration. */
typedef unsigned long long U64;
#define N 2
#define MAX (~0ULL)
static U64 tickets[N], cells[2][2];
static unsigned active;
static unsigned pending, old, cursor, watching;
static U64 observed, target;
#define LOAD(p) __atomic_load_n((p), __ATOMIC_SEQ_CST)
#define STORE(p,v) __atomic_store_n((p),(v),__ATOMIC_SEQ_CST)
/* Test fixture only: call before starting workers. Never reset live tickets. */
void init(void) {
    for (unsigned i=0;i<N;i++) STORE(&tickets[i],0);
    for (unsigned i=0;i<2;i++) { STORE(&cells[i][0],0); STORE(&cells[i][1],MAX); }
    STORE(&active,0); pending=0;
}
U64 read_snapshot(unsigned id) {
    if(id>=N) return MAX;
    U64 t=LOAD(&tickets[id]);
    if((t&1)||t>=MAX-1||!__atomic_compare_exchange_n(&tickets[id],&t,t+1,0,__ATOMIC_SEQ_CST,__ATOMIC_SEQ_CST)) return MAX;
    unsigned a=LOAD(&active);
    U64 v=LOAD(&cells[a][0]), inv=LOAD(&cells[a][1]);
    STORE(&tickets[id],t+2);
    return inv==~v?v:MAX-1;
}
unsigned publish(U64 v) {
    if(pending||v>=MAX-1) return 0;
    old=LOAD(&active); target=v; cursor=0; watching=0;
    STORE(&cells[1-old][0],v); STORE(&cells[1-old][1],~v);
    STORE(&active,1-old); pending=1; return 1;
}
unsigned step(void) {
    if(!pending) return 0;
    while(cursor<N) {
        if(!watching) { observed=LOAD(&tickets[cursor]); watching=1; }
        if((observed&1)&&LOAD(&tickets[cursor])==observed) return 1;
        cursor++; watching=0;
    }
    STORE(&cells[old][0],target); STORE(&cells[old][1],~target); pending=0; return 2;
}
