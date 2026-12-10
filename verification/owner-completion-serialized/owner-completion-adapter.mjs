// Trusted single-lane adapter. Raw engine ABI is not a guest capability boundary.
// Callbacks are synchronous; no blocking wait, async callback or cross-thread claim.
export function ownerPump(raw,capacity,seed=0n){
  if(raw.init(capacity,seed)!==1)throw Error("init");
  const tickets=new WeakMap();
  const gen=x=>BigInt.asUintN(64,x);
  return Object.freeze({
    reserve(){
      // Allocate and register the opaque handle before debiting engine credit.
      const ticket=Object.freeze({});
      const entry=[-1,0n];
      tickets.set(ticket,entry);
      const i=raw.reserve();
      if(i<0)return null;
      entry[0]=i;
      entry[1]=gen(raw.generation(i));
      return ticket;
    },
    complete(t,v){const x=tickets.get(t);return !!x&&raw.complete(x[0],x[1],gen(v))===1},
    cancel(t){const x=tickets.get(t);return !!x&&raw.cancel(...x)===1},
    seal(){raw.seal()},
    runOne(f){
      if(typeof f!=="function")throw TypeError("callback");
      const r=raw.take();
      if(r===1){try{f(gen(raw.value()))}finally{if(raw.finish()!==1)throw Error("credit")}}
      return r;
    }
  });
}
