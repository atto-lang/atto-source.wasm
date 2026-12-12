import test from 'node:test';
import assert from 'node:assert/strict';
import {Mailbox} from '../src/actor-adt-mailbox-v1.mjs';
import {encode} from '../src/actor-adt-data-wire-v1.mjs';
const none=encode({kind:'none'});
test('quota, opaque tickets, owned snapshot and commit FIFO',()=>{
 const a=new Mailbox(2,30),b=new Mailbox(2,30);
 const frame=encode({kind:'ok',value:42n}),t=a.reserve(frame);frame.fill(0);
 const u=a.reserve(encode({kind:'ok',value:-1n})),before=a.stats();
 assert.throws(()=>a.reserve(none),/full/);assert.throws(()=>b.commit(t),/ticket/);
 assert.throws(()=>a.commit({}),/ticket/);assert.deepEqual(a.stats(),before);
 a.commit(u);assert.throws(()=>a.commit(u),/ticket/);assert.throws(()=>a.rollback(u),/ticket/);
 a.commit(t);assert.equal(a.stats().bytes,30);
 assert.deepEqual(a.receive(),{kind:'ok',value:-1n});
 assert.deepEqual(a.receive(),{kind:'ok',value:42n});assert.equal(a.stats().bytes,0);
});
test('close refunds reservations, drains committed, rejects invalid wire',()=>{
 const m=new Mailbox(3,22),a=m.reserve(none),b=m.reserve(none),c=m.reserve(none);
 m.commit(a);const before=m.stats();
 assert.throws(()=>m.reserve(Uint8Array.of(1,2,3)));assert.deepEqual(m.stats(),before);
 m.rollback(b);assert.throws(()=>m.rollback(b),/ticket/);
 m.close();m.close();assert.deepEqual(m.stats(),{reserved:0,queued:1,bytes:7,closed:true});
 assert.throws(()=>m.commit(c),/closed/);assert.throws(()=>m.rollback(c),/ticket/);
 assert.throws(()=>m.reserve(none),/closed/);assert.deepEqual(m.receive(),{kind:'none'});
 assert.equal(m.receive(),undefined);assert.equal(m.stats().bytes,0);
});
test('46,656 exhaustive six-action traces against independent accounting model',()=>{
 for(let start=0;start<46656;start++){
  let code=start,queued=0,closed=false;const pending=new Set(),tickets=[],m=new Mailbox(2,14);
  for(let i=0;i<6;i++){
   const op=code%6;code=Math.floor(code/6);
   if(op===0){if(!closed&&pending.size+queued<2){tickets.push(m.reserve(none));pending.add(tickets.length-1);}else assert.throws(()=>m.reserve(none));}
   else if(op===1||op===2){if(tickets.length){const index=tickets.length-1,t=tickets[index],act=()=>op===1?m.commit(t):m.rollback(t);
    if(pending.has(index)){act();pending.delete(index);if(op===1)queued++;}else assert.throws(act);}}
   else if(op===3){assert.equal(m.receive()!==undefined,queued>0);if(queued>0)queued--;}
   else if(op===4){m.close();closed=true;pending.clear();}
   else assert.throws(()=>m.reserve(Uint8Array.of(1)));
   assert.deepEqual(m.stats(),{reserved:pending.size,queued,bytes:7*(pending.size+queued),closed});
  }
 }
});

test('mixed-size FIFO, old tickets and byte/slot limits: 118098 traces',()=>{
 const vals=[{kind:'none'},{kind:'ok',value:-42n},{kind:'err',value:'é'}],sizes=[7,15,11],frames=vals.map(encode);
 for(const [slots,cap] of [[2,22],[3,21]])for(let start=0;start<59049;start++){
  let code=start,closed=false;const m=new Mailbox(slots,cap),tickets=[],pending=new Map(),queue=[];
  const bytes=()=>[...pending.values(),...queue].reduce((n,k)=>n+sizes[k],0);
  for(let step=0;step<5;step++){
   const op=code%9;code=Math.floor(code/9);
   if(op<=2){
    if(!closed&&pending.size+queue.length<slots&&bytes()+sizes[op]<=cap){tickets.push(m.reserve(frames[op]));pending.set(tickets.length-1,op);}
    else assert.throws(()=>m.reserve(frames[op]));
   }else if(op<=5){
    if(tickets.length){
     const index=op===4?tickets.length-1:0,act=()=>op===5?m.rollback(tickets[index]):m.commit(tickets[index]);
     if(pending.has(index)){act();const k=pending.get(index);pending.delete(index);if(op!==5)queue.push(k);}
     else assert.throws(act);
    }
   }else if(op===6){assert.deepEqual(m.receive(),queue.length?vals[queue.shift()]:undefined);}
   else if(op===7){m.close();closed=true;pending.clear();}
   else assert.throws(()=>m.reserve(Uint8Array.of(1)));
   assert.deepEqual(m.stats(),{reserved:pending.size,queued:queue.length,bytes:bytes(),closed});
  }
 }
 console.log('MIXED_ADT_TRACE_PASS|traces=118098|transitions=590490');
});

test('reservation charges the internal view extent and accepts only ordinary storage',()=>{
 const m=new Mailbox(1,15),frame=encode({kind:'ok',value:42n});
 Object.defineProperty(frame,'length',{value:7});
 Object.defineProperty(frame,Symbol.iterator,{value(){throw new Error('unexpected iterator');}});
 const t=m.reserve(frame);assert.equal(m.stats().bytes,15);m.commit(t);
 assert.deepEqual(m.receive(),{kind:'ok',value:42n});assert.equal(m.stats().bytes,0);
 const before=m.stats();
 assert.throws(()=>m.reserve(new Uint8Array(new SharedArrayBuffer(7))),RangeError);
 assert.deepEqual(m.stats(),before);
});

test('typed poll distinguishes ADT None, open empty and closed drained',()=>{
 const m=new Mailbox(2,14);
 assert.deepEqual(m.poll(),{kind:'open_empty'});
 const t=m.reserve(none),u=m.reserve(none);
 assert.deepEqual(m.poll(),{kind:'open_empty'});
 m.commit(t);m.close();
 assert.throws(()=>m.commit(u),/closed/);
 assert.deepEqual(m.poll(),{kind:'message',value:{kind:'none'}});
 assert.deepEqual(m.poll(),{kind:'closed_drained'});
 assert.deepEqual(m.stats(),{reserved:0,queued:0,bytes:0,closed:true});
});

test('bounded differential lifecycle: 117649 six-operation traces',()=>{
 const actions=7,depth=6;
 for(let start=0;start<actions**depth;start++){
  let code=start,closed=false,accepted=0,delivered=0,discarded=0;
  const pending=new Set(),tickets=[],queue=[],m=new Mailbox(2,14);
  for(let i=0;i<depth;i++){
   const op=code%actions;code=Math.floor(code/actions);
   if(op===0){
    if(!closed&&pending.size+queue.length<2){
     tickets.push(m.reserve(none));pending.add(tickets.length-1);
    }else assert.throws(()=>m.reserve(none));
   }else if(op===1||op===2){
    if(tickets.length){
     const j=tickets.length-1,act=()=>op===1?m.commit(tickets[j]):m.rollback(tickets[j]);
     if(pending.has(j)){act();pending.delete(j);if(op===1){queue.push(j);accepted++;}}
     else assert.throws(act);
    }
   }else if(op===3){
    const result=m.poll();
    if(queue.length){queue.shift();delivered++;assert.deepEqual(result,{kind:'message',value:{kind:'none'}});}
    else assert.deepEqual(result,{kind:closed?'closed_drained':'open_empty'});
   }else if(op===4){
    m.close();closed=true;pending.clear();
   }else if(op===5){
    assert.equal(m.abort(),queue.length);discarded+=queue.length;queue.length=0;closed=true;pending.clear();
   }else{
    assert.throws(()=>m.reserve(Uint8Array.of(1)));
   }
   assert.deepEqual(m.stats(),{reserved:pending.size,queued:queue.length,bytes:7*(pending.size+queue.length),closed});
   assert.equal(accepted,delivered+discarded+queue.length);
  }
 }
});
