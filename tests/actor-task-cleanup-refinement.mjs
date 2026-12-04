// Bounded refinement of the actual trusted host task ledger.
// One context, two registered ordinals, at most one suspension, serial methods.
import {ActorTaskLedger} from '../src/actor-task-lifecycle.mjs';

function explore() {
  const ops = ['start','commit0','commit1','suspend','physical','wake','cancel','finish','cancelDrain','claim','ack','wrongAck','fatal','retire'];
  const initial = {stage:'ready',count:0,cancel:false,parked:false};
  const check = (condition, detail) => { if (!condition) throw Error(detail); };
  function model(s, op) {
    const n = {...s};
    switch (op) {
      case 'start': if (s.stage !== 'ready' || s.cancel) return null; n.stage='running'; break;
      case 'commit0': case 'commit1':
        if (s.stage !== 'running' || s.cancel || s.count !== Number(op.at(-1))) return null;
        n.count++; break;
      case 'suspend': if (s.stage !== 'running' || s.cancel) return null; n.stage='suspending'; n.parked=true; break;
      case 'physical': if (s.stage !== 'suspending') return null; n.stage='suspended'; break;
      case 'wake': if (s.stage !== 'suspended' || s.cancel) return null; n.stage='running'; break;
      case 'cancel': if (s.stage === 'retired') return null; n.cancel=true; break;
      case 'finish': if (s.stage !== 'running') return null; n.stage=s.count?'cleanup-ready':'done'; break;
      case 'cancelDrain': if (!s.cancel || !['ready','suspended'].includes(s.stage)) return null; n.stage=s.count?'cleanup-ready':'done'; break;
      case 'claim': if (s.stage !== 'cleanup-ready') return null; n.stage='cleaning'; break;
      case 'ack': if (s.stage !== 'cleaning') return null; n.count--; n.stage=n.count?'cleanup-ready':'done'; break;
      case 'wrongAck': return null;
      case 'fatal': if (s.stage !== 'cleaning') return null; n.stage='quarantined'; n.cancel=true; break;
      case 'retire': if (s.stage !== 'done') return null; n.stage='retired'; break;
      default: throw Error('unknown op');
    }
    return n;
  }
  function fixture() {
    const l=new ActorTaskLedger(), t=l.admit();
    let wake, receipt;
    return { l,t, apply(op) {
      switch (op) {
        case 'start': return l.startOrResume(t);
        case 'commit0': return l.commitCleanup(t,0);
        case 'commit1': return l.commitCleanup(t,1);
        case 'suspend': wake=l.suspend(t); return;
        case 'physical': return l.confirmSuspendedTurnReturned(t,wake);
        case 'wake': return l.resumeFromWake(t,wake);
        case 'cancel': return l.requestCancel(t);
        case 'finish': return l.completeTurn(t);
        case 'cancelDrain': return l.cleanupCancelled(t);
        case 'claim': receipt=l.claimCleanup(t); return receipt.ordinal;
        case 'ack': return l.confirmCleanupTurnReturned(t,receipt);
        case 'wrongAck': return l.confirmCleanupTurnReturned(t,{ordinal:receipt?.ordinal});
        case 'fatal': return l.quarantineCleanupTurn(t,receipt);
        case 'retire': return l.retire(t);
      }
    }};
  }
  function observe(f,s) {
    if (s.stage==='retired') { check(f.l.outstanding===0 && f.l.isQuiescent(),'retirement'); return; }
    check(f.l.stage(f.t)===s.stage,'stage '+s.stage);
    check(f.l.isCancellationRequested(f.t)===s.cancel,'cancel state');
    check(f.l.outstanding===1 && !f.l.isQuiescent(),'premature refund');
  }
  const queue=[{s:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
  let attempts=0,accepted=0,denied=0;
  for(let i=0;i<queue.length;i++) {
    const {s,trace}=queue[i];
    for(const op of ops) {
      // Bound to one suspension; additional epochs are tested by existing suite.
      if(op==='suspend'&&s.parked) continue;
      const expected=model(s,op);
      const f=fixture();
      for(const prev of trace) f.apply(prev);
      observe(f,s);
      let ok=true, value;
      try { value=f.apply(op); } catch { ok=false; }
      attempts++;
      check(ok===Boolean(expected),JSON.stringify({s,trace,op,ok,expected}));
      if(!expected) { denied++; observe(f,s); continue; }
      accepted++;
      if(op==='claim')check(value===s.count-1,'LIFO claim');
      observe(f,expected);
      const k=JSON.stringify(expected);
      if(!seen.has(k)){seen.add(k);queue.push({s:expected,trace:[...trace,op]});}
    }
  }
  return {states:seen.size,attempts,accepted,denied};
}
console.log(JSON.stringify(explore()));
