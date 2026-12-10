/* Freestanding single-owner Wasm reference; not Atto compiler lowering. */
typedef unsigned int U;
typedef unsigned long long V;
#define N 64
#define MAX_BYTES (8+N*184)
#define NIL (-1)
static struct Slot { U off,n,req,g; int p,q,fp,fq,indexed; } a[N];
static unsigned char bytes[MAX_BYTES];
static int heads[17],vac[N],cap,empty,first=NIL,last=NIL;
static U limit=8,tail=8,live,requested,mask,gen;
static V incarnation,output;
static void check(int ok){if(!ok)__builtin_trap();}
static int cls(U n){check(n>=56&&n<=184&&n%8==0);return (int)((n-56)/8);}
static void insert(int i){struct Slot *e=&a[i];check(e->n&&!e->req&&!e->indexed);int k=cls(e->n);e->fp=NIL;e->fq=heads[k];if(e->fq>=0)a[e->fq].fp=i;heads[k]=i;e->indexed=1;mask|=1U<<k;}
static void remove_free(int i){struct Slot *e=&a[i];check(e->indexed);int k=cls(e->n);if(e->fp>=0)a[e->fp].fq=e->fq;else heads[k]=e->fq;if(e->fq>=0)a[e->fq].fp=e->fp;e->fp=e->fq=NIL;e->indexed=0;if(heads[k]<0)mask&=~(1U<<k);}
static int link(int p,U off,U n){check(empty>0);int i=vac[--empty];struct Slot *e=&a[i];check(!e->n);e->off=off;e->n=n;e->p=p;e->q=p<0?first:a[p].q;if(p<0)first=i;else a[p].q=i;if(e->q<0)last=i;else a[e->q].p=i;return i;}
static void unlink(int i){struct Slot e=a[i];check(e.n&&!e.req&&!e.indexed&&empty<cap);if(e.p<0)first=e.q;else a[e.p].q=e.q;if(e.q<0)last=e.p;else a[e.q].p=e.p;a[i].off=a[i].n=a[i].g=0;a[i].p=a[i].q=NIL;vac[empty++]=i;}
static void merge(int l,int r){check(a[l].q==r&&!a[l].req&&!a[r].req&&!a[l].indexed&&!a[r].indexed);a[l].n+=a[r].n;check(a[l].n<=184);unlink(r);}
V reset(U lim,U slots){if(tail!=8||live||requested||incarnation==~0ULL||lim<8||lim>MAX_BYTES||lim%8||slots>N)return 0;limit=lim;cap=empty=(int)slots;first=last=NIL;gen=mask=0;for(int i=0;i<17;i++)heads[i]=NIL;for(int i=0;i<cap;i++){vac[i]=cap-i-1;a[i].off=a[i].n=a[i].req=a[i].g=0;a[i].p=a[i].q=a[i].fp=a[i].fq=NIL;a[i].indexed=0;}return ++incarnation;}
static int resolve(V arena,V receipt){U raw=(U)receipt,g=(U)(receipt>>32);if(!incarnation||arena!=incarnation||!raw||raw>(U)cap||!g)return NIL;int i=(int)(raw-1);return a[i].req&&a[i].g==g?i:NIL;}
V allocate(U c){if(!incarnation||c>16||gen==~0U)return 0;U n=56+8*c,eligible=mask&(~0U<<c);int i;if(eligible){i=heads[__builtin_ctz(eligible)];remove_free(i);}else{if(!empty||n>limit-tail)return 0;i=link(last,tail,n);tail+=n;}struct Slot *e=&a[i];U rem=e->n-n;if(rem>=56&&empty){e->n=n;int r=link(i,e->off+n,rem),q=a[r].q;if(q>=0&&!a[q].req&&a[q].n+rem<=184){remove_free(q);merge(r,q);}insert(r);}e->req=n;e->g=++gen;live+=e->n;requested+=n;return ((V)gen<<32)|(U)(i+1);}
int close_receipt(V arena,V receipt){int i=resolve(arena,receipt);if(i<0)return 0;struct Slot *e=&a[i];for(U j=e->off;j<e->off+e->n;j++)bytes[j]=0;live-=e->n;requested-=e->req;e->req=e->g=0;int p=e->p;if(p>=0&&!a[p].req&&a[p].n+e->n<=184){remove_free(p);merge(p,i);i=p;}int q=a[i].q;if(q>=0&&!a[q].req&&a[i].n+a[q].n<=184){remove_free(q);merge(i,q);}insert(i);return 1;}
static int address(V arena,V receipt,U slot){int i=resolve(arena,receipt);return i>=0&&slot<(a[i].req-56)/8?(int)(a[i].off+56+8*slot):NIL;}
int write_slot(V arena,V receipt,U slot,V value){int off=address(arena,receipt,slot);if(off<0)return 0;for(U j=0;j<8;j++)bytes[(U)off+j]=(unsigned char)(value>>(8*j));return 1;}
int read_slot(V arena,V receipt,U slot){output=0;int off=address(arena,receipt,slot);if(off<0)return 0;for(U j=0;j<8;j++)output|=(V)bytes[(U)off+j]<<(8*j);return 1;}
V read_value(void){return output;}
U trim_one(void){if(last<0||a[last].req)return 0;int i=last;U n=a[i].n;tail=a[i].off;remove_free(i);unlink(i);return n;}
U usage(U i){switch(i){case 0:return requested;case 1:return live;case 2:return tail-8-live;case 3:return tail-8;default:__builtin_trap();}}
int audit(void){int seen[N],indexed[N],vacant[N];for(int i=0;i<N;i++)seen[i]=indexed[i]=vacant[i]=0;U off=8,l=0,r=0,bits=0;int p=NIL;for(int i=first;i>=0;i=a[i].q){check(i<cap&&!seen[i]++);struct Slot e=a[i];check(e.p==p&&e.off==off&&off<=tail&&e.n<=tail-off);cls(e.n);if(e.req){cls(e.req);check(e.req<=e.n&&e.g&&e.g<=gen&&!e.indexed);for(int j=0;j<cap;j++)if(j!=i&&a[j].req)check(a[j].g!=e.g);l+=e.n;r+=e.req;}else{check(e.indexed&&!e.g);if(p>=0&&!a[p].req)check(a[p].n+e.n>184);for(U j=off;j<off+e.n;j++)check(bytes[j]==0);}off+=e.n;p=i;}check(p==last&&off==tail&&tail<=limit&&l==live&&r==requested);for(int k=0;k<17;k++){p=NIL;if(heads[k]>=0)bits|=1U<<k;for(int i=heads[k];i>=0;i=a[i].fq){check(i<cap&&!indexed[i]++);struct Slot e=a[i];check(e.indexed&&!e.req&&cls(e.n)==k&&e.fp==p);p=i;}}check(bits==mask&&empty>=0&&empty<=cap);for(int j=0;j<empty;j++){int i=vac[j];check(i>=0&&i<cap&&!vacant[i]++);}for(int i=0;i<cap;i++)check(seen[i]+vacant[i]==1&&seen[i]==(a[i].n!=0)&&indexed[i]==a[i].indexed);return 1;}
