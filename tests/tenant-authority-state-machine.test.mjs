import test from "node:test";
import {OresVM} from "../src/tenant-vm.mjs";

// Bounded synchronous registry refinement: no worker execution or OS isolation.
// Explore one representative trace per abstract state, including stale
// generation identities. The real registry is replayed for each outgoing edge.
function verifyAuthority(Host) {
  const ids = ["a", "b"];
  const ops = ["create","start","beginShutdown","completeShutdown","destroy","snapshot"];
  const rules = {start:{created:"running"}, beginShutdown:{created:"quiescing",running:"quiescing"},
    completeShutdown:{quiescing:"stopped"}, destroy:{stopped:"absent"}};
  let transitions=0, denied=0, accepted=0, stateCount=0, staleChecks=0;
  const ensure=(ok,msg)=>{if(!ok)throw Error(msg);};
  const key=s=>JSON.stringify(s);
  const clone=s=>s.map(entries=>entries.map(e=>({...e})));
  const live=entries=>entries.find(e=>e.phase!=="absent");
  function oracle(state, action, capacity) {
    const next=clone(state), entries=next[action.id];
    if(action.op==="create") {
      if(live(entries)||next.filter(e=>live(e)).length>=capacity)return null;
      const generation=next.reduce((sum,e)=>sum+e.length,0)+1;
      entries.push({generation,phase:"created"});
      return next;
    }
    const e=entries[action.generation];
    if(!e||e.phase==="absent")return null;
    if(action.op==="snapshot")return next;
    const phase=rules[action.op]?.[e.phase];
    if(!phase)return null;
    e.phase=phase;
    return next;
  }
  function replay(trace, capacity) {
    const vm=new Host({maxTenants:capacity,maxWorkers:1});
    const handles=[[],[]];
    const foreign=new Host().createIsolate({tenantId:"a"});
    let reads=0;
    const poison={get tenantId(){reads++;throw Error("authority accessor ran");}};
    const check=(state)=>{
      for(let id=0;id<2;id++) {
        for(let g=0;g<handles[id].length;g++) {
          const e=state[id][g], handle=handles[id][g];
          let actual, error;
          try{actual=vm.snapshot(handle);}catch(err){error=err;}
          if(e.phase==="absent"){
            ensure(error&&/stale or foreign/.test(error.message),"stale snapshot admitted");
            staleChecks++;
          }else{
            ensure(!error&&actual.tenantId===ids[id]&&actual.generation===e.generation&&
              actual.phase===e.phase&&actual.activeWorkers===0&&actual.maxWorkers===1,"state divergence");
          }
        }
      }
      for(const bad of [foreign,poison]){
        let error;try{vm.snapshot(bad);}catch(e){error=e;}
        ensure(error&&/stale or foreign/.test(error.message),"foreign authority diagnostic");
      }
      ensure(reads===0,"forged accessor evaluated");
    };
    let state=[[],[]];
    check(state);
    for(const action of trace) {
      const expected=oracle(state,action,capacity);
      let value,error;
      try{
        value=action.op==="create"?vm.createIsolate({tenantId:ids[action.id]}):
          vm[action.op](handles[action.id][action.generation]);
      }catch(e){error=e;}
      ensure(Boolean(expected)===!error,"admission divergence "+JSON.stringify({state,action,error:String(error)}));
      if(expected&&action.op==="create"){
        ensure(value.generation===expected[action.id].at(-1).generation,"generation not monotone");
        handles[action.id].push(value);
      }
      if(expected)state=expected;
      check(state);
    }
    return state;
  }
  for(const capacity of [1,2]){
    const initial=[[],[]], visited=new Set([key(initial)]);
    let layer=[{state:initial,trace:[]}];
    for(let depth=0;depth<9&&layer.length;depth++){
      const next=[];
      for(const {state,trace} of layer){
        stateCount++;
        const actions=[];
        for(let id=0;id<2;id++){
          actions.push({id,op:"create"});
          // All actual old and live handles, not just the latest generation.
          for(let generation=0;generation<state[id].length;generation++)
            for(const op of ops.slice(1))actions.push({id,generation,op});
        }
        for(const action of actions){
          const expected=oracle(state,action,capacity), edge=[...trace,action];
          const actual=replay(edge,capacity);
          ensure(key(actual)===key(expected??state),"model trace divergence");
          transitions++;
          if(!expected){denied++;continue;}
          accepted++;
          const k=key(expected);
          if(!visited.has(k)){visited.add(k);next.push({state:expected,trace:edge});}
        }
      }
      layer=next;
    }
  }
  ensure(transitions>1000&&denied>0&&accepted>0&&staleChecks>0,"vacuous state exploration");
  return {transitions,denied,accepted,stateCount,staleChecks};
}

test("bounded tenant authority lifecycle refines independent state model",()=>{
  const result=verifyAuthority(OresVM);
  console.log("TENANT_AUTHORITY_STATE_MACHINE_PASS",JSON.stringify(result));
});
