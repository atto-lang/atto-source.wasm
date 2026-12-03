import test from 'node:test';
import assert from 'node:assert/strict';
import {ActorArena} from '../src/actor-arena.mjs';
const PAGE=65536;
test('logical byte quota and frame limit remain failure-atomic',()=>{
 const arena=new ActorArena({actorId:1,incarnation:1});
 const turn=arena.beginTurn();
 const ex=arena.startStack(turn);
 let cases=0;
 for(const a of [1,2,32768,65535,65536]) {
  const first=arena.pushStackFrame(turn,ex,a);
  for(const b of [1,2,32768,65535,65536]){
   if(a+b<=PAGE){const second=arena.pushStackFrame(turn,ex,b);assert.equal(arena.stackBytesInUse,a+b);arena.popStackFrame(turn,ex,second);}
   else assert.throws(()=>arena.pushStackFrame(turn,ex,b),/byte quota/);
   assert.equal(arena.stackBytesInUse,a);cases++;
  }
  arena.popStackFrame(turn,ex,first);assert.equal(arena.stackBytesInUse,0);
 }
 const frames=[];
 for(let i=0;i<64;i++)frames.push(arena.pushStackFrame(turn,ex,1));
 assert.throws(()=>arena.pushStackFrame(turn,ex,1),/frame quota/);
 assert.equal(arena.stackBytesInUse,64);
 while(frames.length)arena.popStackFrame(turn,ex,frames.pop());
 arena.finishStack(turn,ex);arena.endTurn(turn);arena.retire();
 assert.equal(cases,25);
});
test('suspended executions retain charge; cancellation releases only selected stack',()=>{
 const arena=new ActorArena({actorId:2,incarnation:1});
 const executions=[], tickets=[];
 for(let i=0;i<8;i++){
  const t=arena.beginTurn(), ex=arena.startStack(t);
  arena.pushStackFrame(t,ex,i+1);
  const ticket=arena.suspendStack(t,ex);
  assert.throws(()=>arena.resumeStack(t,ticket),/new physical turn/);
  executions.push(ex);tickets.push(ticket);arena.endTurn(t);
  assert.equal(arena.stackBytesInUse,(i+1)*(i+2)/2);
 }
 const t=arena.beginTurn();
 assert.throws(()=>arena.startStack(t),/execution quota/);
 assert.equal(arena.stackExecutionCount,8);assert.equal(arena.stackBytesInUse,36);
 const ex=arena.resumeStack(t,tickets[0]);assert.equal(ex,executions[0]);
 arena.cancelStack(t,executions[7]);assert.equal(arena.stackBytesInUse,28);
 arena.cancelStack(t,ex);assert.equal(arena.stackBytesInUse,27);
 assert.throws(()=>arena.resumeStack(t,tickets[7]),/stale/);
 for(let i=1;i<7;i++)arena.cancelStack(t,executions[i]);
 assert.equal(arena.stackExecutionCount,0);assert.equal(arena.stackBytesInUse,0);
 arena.endTurn(t);arena.retire();
});
