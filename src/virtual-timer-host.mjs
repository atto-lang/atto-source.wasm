// Trusted, serialized host clock. No wall-clock reads, guest imports, or
// automatic microtask pumping. Explicit owner advances to a time and grants
// a finite callback budget; equal deadlines use non-reused admission identity.
const MAX=(1n<<63n)-1n, MAX_ID=(1n<<64n)-1n;
function ns(value) {
  if(typeof value!=='bigint'||value<0n||value>MAX)throw Error('InvalidVirtualTime');
  return value;
}
export function create_virtual_timer_host({epoch=0n,capacity=64}={}) {
  ns(epoch);
  if(!Number.isInteger(capacity)||capacity<1||capacity>4096)throw Error('InvalidCapacity');
  let now=epoch,issued=0n,advancing=false;
  const pending=new Map();
  function arm_at(deadline,callback) {
    ns(deadline);
    if(typeof callback!=='function')throw Error('InvalidCallback');
    if(pending.size>=capacity)throw Error('VirtualTimerCapacity');
    if(issued>=MAX_ID-1n)throw Error('VirtualTimerIdentityExhausted');
    const id=++issued;
    pending.set(id,{id,deadline_ns:deadline,callback});
    return id;
  }
  function schedule(callback,ms) {
    if(!Number.isInteger(ms)||ms<0||ms>2147483647)throw Error('InvalidVirtualDelay');
    const delay=BigInt(ms)*1000000n;
    if(delay>MAX-now)throw Error('VirtualDeadlineOverflow');
    return arm_at(now+delay,callback);
  }
  function cancel(id) { return pending.delete(id); }
  function advance_to(target,budget=capacity) {
    if(advancing)throw Error('VirtualAdvanceReentrant');
    ns(target);
    if(target<now)throw Error('VirtualClockRegression');
    if(!Number.isInteger(budget)||budget<0||budget>4096)throw Error('InvalidDispatchBudget');
    now=target;
    advancing=true;
    const receipts=[];
    try {
      while(receipts.length<budget) {
        let next;
        for(const event of pending.values()) {
          if(event.deadline_ns>now)continue;
          if(!next||event.deadline_ns<next.deadline_ns||
              (event.deadline_ns===next.deadline_ns&&event.id<next.id))next=event;
        }
        if(!next)break;
        // Consume before callback. An exception propagates, never restores
        // the event. Unprocessed events remain pending at the advanced time.
        pending.delete(next.id);
        receipts.push(Object.freeze({id:next.id,deadline_ns:next.deadline_ns,observed_ns:now}));
        next.callback();
      }
      return Object.freeze(receipts);
    } finally {advancing=false;}
  }
  return Object.freeze({now_ns:()=>now,arm_at,schedule,cancel,advance_to,get pending(){return pending.size;}});
}
