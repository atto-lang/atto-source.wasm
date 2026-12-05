/* HOST_ONLY: real wasm32 atomic instructions. Fixed shared cell and four host-owned
 * receipt slots. No Atto guest lowering, allocation, ownership or scheduler authority.
 * All admitted orders are conservatively strengthened to seq_cst. */
typedef long long I64;
#define N 4u
#define LOAD(p) __atomic_load_n((p),__ATOMIC_SEQ_CST)
#define STORE(p,v) __atomic_store_n((p),(v),__ATOMIC_SEQ_CST)
static I64 cell, receipts[N];
enum { OK=0, OVERFLOW=1, INVALID=2, MISMATCH=3 };
static int load_order(unsigned o){return o==0||o==1||o==4;}
static int store_order(unsigned o){return o==0||o==2||o==4;}
static int cas_order(unsigned s,unsigned f){
    return s<=4 && (f==0 || (f==1&&(s==1||s==3||s==4)) || (f==4&&s==4));
}
/* Test setup only, before any concurrent access. Do not reset live storage. */
void init(I64 v){STORE(&cell,v);for(unsigned i=0;i<N;i++)STORE(&receipts[i],0);}
I64 observe(void){return LOAD(&cell);}
I64 receipt(unsigned slot){return slot<N?LOAD(&receipts[slot]):0;}
unsigned checked_load(unsigned order,unsigned slot){
    if(slot>=N||!load_order(order))return INVALID;
    STORE(&receipts[slot],LOAD(&cell));return OK;
}
unsigned checked_store(I64 v,unsigned order){
    if(!store_order(order))return INVALID;
    STORE(&cell,v);return OK;
}
unsigned checked_cas(I64 expected,I64 desired,unsigned success,unsigned failure,unsigned slot){
    if(slot>=N||!cas_order(success,failure))return INVALID;
    int ok=__atomic_compare_exchange_n(&cell,&expected,desired,0,__ATOMIC_SEQ_CST,__ATOMIC_SEQ_CST);
    STORE(&receipts[slot],expected);return ok?OK:MISMATCH;
}
/* op: 0 add, 1 sub, 2 and, 3 or, 4 xor, 5 swap. Successful old value
 * published to the calling worker's exclusive slot. Invalid/overflow leave
 * the cell and receipt unchanged by this invocation. */
unsigned checked_rmw(unsigned op,I64 delta,unsigned order,unsigned slot){
    if(op>5||order>4||slot>=N)return INVALID;
    I64 old=LOAD(&cell);
    for(;;){
        I64 next;
        switch(op){
        case 0: if(__builtin_add_overflow(old,delta,&next))return OVERFLOW;break;
        case 1: if(__builtin_sub_overflow(old,delta,&next))return OVERFLOW;break;
        case 2: next=old&delta;break;
        case 3: next=old|delta;break;
        case 4: next=old^delta;break;
        case 5: next=delta;break;
        default: return INVALID;
        }
        I64 expected=old;
        if(__atomic_compare_exchange_n(&cell,&expected,next,0,__ATOMIC_SEQ_CST,__ATOMIC_SEQ_CST)){
            STORE(&receipts[slot],old);return OK;
        }
        old=expected;
    }
}
