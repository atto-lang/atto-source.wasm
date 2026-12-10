// Serialized host reference; raw ABI must remain inside trusted adapter.
const END=(1n<<64n)-1n;
export function newRawPump(){
  let p=null;
  function release(i){const x=p.slots[i];x.phase=0;x.value=0n;p.live--;if(x.g!==END)p.free[p.freeCount++]=i}
  function valid(i,g){return Number.isInteger(i)&&i>=0&&i<p.slots.length&&p.slots[i].g===BigInt.asUintN(64,g)&&p.slots[i].phase===1}
  return {
    init(n,seed){
      if(p||!Number.isInteger(n)||n<1||n>64)return 0;
      seed=BigInt.asUintN(64,seed);
      p={slots:Array.from({length:n},()=>({phase:0,g:seed,value:0n})),free:new Int32Array(n),ready:new Int32Array(n),freeCount:0,head:0,tail:0,count:0,live:0,active:-1,sealed:false};
      if(seed!==END)for(let i=n-1;i>=0;i--)p.free[p.freeCount++]=i;
      return 1;
    },
    reserve(){if(p.sealed||!p.freeCount)return -1;const i=p.free[--p.freeCount],x=p.slots[i];x.g++;x.phase=1;p.live++;return i},
    generation(i){return p.slots[i].g},
    complete(i,g,v){if(!valid(i,g))return 0;const x=p.slots[i];x.value=BigInt.asUintN(64,v);x.phase=2;p.ready[p.tail]=i;p.tail=(p.tail+1)%p.ready.length;p.count++;return 1},
    cancel(i,g){if(!valid(i,g))return 0;release(i);return 1},
    seal(){p.sealed=true},
    take(){if(p.active!==-1)return 3;if(!p.count)return p.sealed&&!p.live?2:0;const i=p.ready[p.head];p.head=(p.head+1)%p.ready.length;p.count--;p.slots[i].phase=3;p.active=i;return 1},
    value(){return p.slots[p.active].value},
    finish(){if(p.active===-1)return 0;release(p.active);p.active=-1;return 1}
  };
}
