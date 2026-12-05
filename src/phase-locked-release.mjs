export const MAX_TIME_NS=(1n<<63n)-1n;
// Pure checked release arithmetic, aligned with the Java/LLVM/Forge host
// helpers. Cursor 0 denotes no publication; no timer registration, clock
// read, scheduler admission, or guest execution authority follows.
export function phase_locked_next(period, last, elapsed) {
  if ([period,last,elapsed].some(x=>typeof x!=='bigint'||x<0n||x>MAX_TIME_NS) ||
      period===0n || last===MAX_TIME_NS) return null;
  const next=last+1n, due=elapsed/period;
  const index=next>due?next:due;
  if(index===MAX_TIME_NS || index>MAX_TIME_NS/period) return null;
  const release=index*period;
  return {index,delay_ns:release>elapsed?release-elapsed:0n,skipped:index-next};
}
