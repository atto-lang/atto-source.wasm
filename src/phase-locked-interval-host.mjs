// Trusted host pull-based periodic release cursor. No guest import or
// autonomous actor dispatch. One outstanding next() per logical interval.
const MAX=(1n<<63n)-1n;
export function create_phase_locked_interval({period,signal,sample,wait_until,next_release,is_open=()=>true}) {
  if(typeof period!=='bigint'||period<=0n||period>MAX)throw Error('InvalidPeriod');
  if(signal!==undefined && !(signal instanceof AbortSignal))throw Error('InvalidAbortSignal');
  function check_open(){
    if(!is_open()||signal?.aborted)throw Error('IntervalClosed');
  }
  check_open();
  const epoch=sample();
  if(typeof epoch!=='bigint'||epoch<0n||epoch>MAX)throw Error('InvalidMonotonicClock');
  let last=0n,observed=epoch,busy=false;
  function elapsed(){
    const now=sample();
    if(typeof now!=='bigint'||now<0n||now>MAX)throw Error('InvalidMonotonicClock');
    if(now<observed)throw Error('ClockWentBackwards');
    observed=now;
    return now-epoch;
  }
  function plan(e){
    const p=next_release(period,last,e);
    if(p===null||p.index>(MAX-epoch)/period)throw Error('IntervalOverflow');
    return p;
  }
  return Object.freeze({
    get last_index(){return last;},
    async next(){
      if(busy)throw Error('IntervalBusy');
      check_open();busy=true;
      try {
        const started=elapsed();
        const initial=plan(started);
        const deadline=epoch+initial.index*period;
        check_open();
        const receipt=await wait_until(deadline,epoch+started);
        check_open();
        if(typeof receipt!=='bigint'||receipt<deadline||receipt<observed||receipt>MAX)
          throw Error('InvalidIntervalReceipt');
        observed=receipt;
        const now=elapsed();
        check_open();
        if(epoch+now<deadline)throw Error('EarlyIntervalReceipt');
        const p=plan(now);
        if(p.delay_ns!==0n)throw Error('EarlyIntervalReceipt');
        last=p.index;
        return Object.freeze({index:p.index,skipped:p.skipped,release_ns:epoch+p.index*period});
      } finally {busy=false;}
    }
  });
}
