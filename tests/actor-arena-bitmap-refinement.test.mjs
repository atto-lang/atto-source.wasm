import test from 'node:test';
import assert from 'node:assert/strict';
import {ActorArena} from '../src/actor-arena.mjs';

// Bounded refinement, not an unbounded allocator proof. Pre-reserve the
// persistent page except a four-block window, then exhaustively compare the
// observable allocation/drop behavior with an independent bitmap model.
// A first-fit position is internal: we compare admission, capacity and bytes,
// not addresses or implementation-private metadata.
const PAGE=65536, BLOCK=16, BLOCKS=4, SLOTS=3;
const actions=Array.from({length:SLOTS},(_,i)=>[[i,0],[i,1],[i,2]]).flat();
const initial=Array(SLOTS).fill(null);
const key=s=>JSON.stringify(s);
const enabled=(s,[i,n])=>n===0?s[i]!==null:s[i]===null;
function transition(s,[i,n]){
  const next=s.slice();
  if(n===0){next[i]=null;return next;}
  const used=Array(BLOCKS).fill(false);
  for(const range of s)if(range)
    for(let j=range[0];j<range[0]+range[1];j++)used[j]=true;
  for(let p=0;p+n<=BLOCKS;p++){
    if(used.slice(p,p+n).some(Boolean))continue;
    next[i]=[p,n];return next;
  }
  return null;
}
function fixture(){
  const arena=new ActorArena({actorId:1,incarnation:1}), turn=arena.beginTurn();
  const sentinel=arena.allocPersistent(turn,PAGE-BLOCK*BLOCKS);
  const marker=new Uint8Array(PAGE-BLOCK*BLOCKS).fill(0xa5);
  const observed=new Uint8Array(marker.length);
  arena.write(turn,sentinel,marker);
  // Force the window into the explicit free list, with no unallocated tail.
  const window=arena.allocPersistent(turn,BLOCK*BLOCKS);
  arena.dropPersistent(turn,window);
  assert.throws(()=>arena.read(turn,window),/stale/);
  const handles=Array(SLOTS).fill(null);
  const check=s=>{
    for(let i=0;i<SLOTS;i++){
      assert.equal(handles[i]!==null,s[i]!==null);
      if(!s[i])continue;
      const view=new Uint8Array(s[i][1]*BLOCK);
      arena.readInto(turn,handles[i],view);
      assert.ok(view.every(b=>b===i+1),'live allocation was modified or aliased');
    }
  };
  const perform=(state,action)=>{
    const [i,n]=action, next=transition(state,action);
    if(!next){
      assert.throws(()=>arena.allocPersistent(turn,n*BLOCK),/arena quota exhausted/);
      check(state);
      return null;
    }
    if(n===0){
      const stale=handles[i];
      arena.dropPersistent(turn,stale);
      handles[i]=null;
      assert.throws(()=>arena.read(turn,stale),/stale/);
      assert.throws(()=>arena.dropPersistent(turn,stale),/stale/);
    }else{
      const h=arena.allocPersistent(turn,n*BLOCK);
      const view=new Uint8Array(n*BLOCK);
      arena.readInto(turn,h,view);
      assert.ok(view.every(b=>b===0),'reissued bytes must be zero');
      arena.write(turn,h,view.fill(i+1));
      handles[i]=h;
    }
    check(next);
    return next;
  };
  return {perform,finish(){
    arena.readInto(turn,sentinel,observed);
    assert.deepEqual(observed,marker,'fixed neighbor was altered');
    for(const h of handles)if(h)arena.dropPersistent(turn,h);
    const entire=arena.allocPersistent(turn,BLOCK*BLOCKS);
    assert.ok(arena.read(turn,entire).every(b=>b===0),'all window capacity must coalesce and scrub');
    arena.dropPersistent(turn,entire);arena.dropPersistent(turn,sentinel);
    arena.endTurn(turn);arena.retire();
  }};
}

test('bounded four-block persistent allocator refines bitmap capacity and ownership model',()=>{
  const queue=[{state:initial,path:[]}], seen=new Set([key(initial)]);
  let accepted=0,denied=0;
  for(const {state,path} of queue){
    for(const action of actions){
      if(!enabled(state,action))continue;
      const f=fixture();
      try{
        let s=initial;
        for(const prior of path){s=f.perform(s,prior);assert.ok(s);}
        assert.deepEqual(s,state);
        const next=f.perform(s,action);
        if(next){
          accepted++;
          if(!seen.has(key(next))){
            seen.add(key(next));queue.push({state:next,path:[...path,action]});
          }
        }else denied++;
      }finally{f.finish();}
    }
  }
  assert.equal(seen.size,136);
  assert.equal(accepted,459);
  assert.equal(denied,72);
});
