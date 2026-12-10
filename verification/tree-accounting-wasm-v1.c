/* HOST_REFERENCE_ONLY: independent logical model, not an Atto-generated guest. */
static const int parent[6]={0,0,0,1,2,4};
static const int nodes[3]={0,3,5};
static const int cap[6][2]={{3,3},{2,2},{3,3},{2,2},{2,3},{3,3}};
static const int charge[2][2]={{2,1},{1,2}};
static int live[2],stale[2],debt[6][2];
static void recompute(const int owners[2],int out[6][2]){
    for(int n=0;n<6;++n)for(int p=0;p<2;++p)out[n][p]=0;
    for(int i=0;i<2;++i)if(owners[i]>=0){
        int n=owners[i];
        for(;;){for(int p=0;p<2;++p)out[n][p]+=charge[i][p];if(n==0)break;n=parent[n];}
    }
}
void reset(void){for(int i=0;i<2;++i){live[i]=-1;stale[i]=0;}recompute(live,debt);}
int used(int n,int p){return n>=0&&n<6&&p>=0&&p<2?debt[n][p]:-1;}
int step(int action){
    if(action<0||action>=18)return -1;
    int i=action%2,op=action/2,proposed[2]={live[0],live[1]},next[6][2];
    if(op<3&&live[i]<0)proposed[i]=nodes[op];
    else if(op>=3&&op<6&&live[i]>=0&&live[i]!=nodes[op-3])proposed[i]=nodes[op-3];
    else if(op==6&&live[i]>=0)proposed[i]=-1;
    else if(op>=7&&stale[i])return 0;
    else return 0;
    recompute(proposed,next);
    for(int n=0;n<6;++n)for(int p=0;p<2;++p)if(next[n][p]>cap[n][p])return 0;
    if(op>=3)stale[i]=1;
    live[i]=proposed[i];recompute(live,debt);return 1;
}
