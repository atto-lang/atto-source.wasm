// Actual host gate differential checks; no physical Wasm memory pin or scheduler proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {PinnedContinuationGate} from '../src/pinned-continuation-gate.mjs';
function differential(Gate){
 const eq=(a,b,m)=>{if(a!==b)throw Error(m+": "+a+" != "+b);};
 const ops=["shared","exclusive","release-first","release-last","settle","ack","claim","finish","retire","stale-ack"];
 const ticket={actorId:1,generation:2,operationId:1},stale={...ticket,generation:1};
 function replay(trace){
  const gate=new Gate(ticket),receipts=[];
  let terminal=null,acked=false,claimed=false,finished=false,retired=false;
  const count=mode=>receipts.filter(r=>r.active&&r.mode===mode).length;
  for(const op of trace){
   switch(op){
    case "shared":case "exclusive":{
     const want=terminal===null&&!retired&&count("exclusive")===0&&(op==="shared"||count("shared")===0);
     const actual=gate.acquire(ticket,1,op);eq(actual!==null,want,op);
     if(want)receipts.push({actual,mode:op,active:true});break;
    }
    case "release-first":case "release-last":{
     const r=op==="release-first"?receipts[0]:receipts[receipts.length-1],want=!!r?.active;
     eq(gate.release(ticket,1,r?.actual),want,op);if(want)r.active=false;break;
    }
    case "settle":{const want=terminal===null&&!retired;eq(gate.settle(ticket,"success"),want,op);if(want)terminal="success";break;}
    case "ack":{const want=terminal!==null&&!acked;eq(gate.brokerAcknowledge(ticket),want,op);if(want)acked=true;break;}
    case "claim":{const want=acked&&!claimed;eq(gate.claimResume(ticket),want,op);if(want)claimed=true;break;}
    case "finish":{const want=claimed&&!finished;eq(gate.finishResume(ticket),want,op);if(want)finished=true;break;}
    case "retire":{const want=!retired&&acked&&finished&&count("shared")+count("exclusive")===0;eq(gate.tryRetire(ticket),want,op);if(want)retired=true;break;}
    case "stale-ack":eq(gate.brokerAcknowledge(stale),false,op);break;
   }
   eq(gate.terminal,terminal,"terminal");eq(gate.retired,retired,"retired");
   eq(gate.liveReceipts,count("shared")+count("exclusive"),"receipt count");
   eq(gate.loanState.shared,count("shared"),"shared");eq(gate.loanState.exclusive,count("exclusive")===1,"exclusive");
  }
 }
 let traces=0,steps=0;
 function walk(t){if(t.length===5){replay(t);traces++;steps+=t.length;return;}for(const op of ops)walk([...t,op]);}
 walk([]);
 // Long trace verifies that a retained loan blocks retirement after resume finishes.
 replay(["shared","settle","ack","claim","finish","retire","release-first","retire","retire"]);
 const edge=new Gate(ticket),rs=[];
 for(let i=0;i<64;i++){const r=edge.acquire(ticket,1,"shared");if(!r)throw Error("capacity before limit");rs.push(r);}
 eq(edge.acquire(ticket,1,"shared"),null,"bounded receipt capacity");
 eq(edge.release(ticket,1,rs[0]),true,"release returns one credit");
 eq(edge.acquire(ticket,1,"shared")!==null,true,"credit reused");
 eq(edge.release(ticket,1,rs[0]),false,"old receipt cannot release successor");
 eq(edge.liveReceipts,64,"exact credits");
 return {traces,steps,longTraceControls:1,boundaryControls:5};
}
test('bounded lifecycle and loan retention agree with independent reference',()=>{
 assert.deepEqual(differential(PinnedContinuationGate),{traces:100000,steps:500000,longTraceControls:1,boundaryControls:5});
});
