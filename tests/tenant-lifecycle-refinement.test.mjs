import test from "node:test";
import assert from "node:assert/strict";
import {OresVM} from "../src/tenant-vm.mjs";

// Finite host lifecycle refinement: two tenant identities, no guest execution.
// Generation identities are checked separately from the quotient state graph.
const ids = ["a", "b"];
const actions = ids.flatMap((_,i) => ["create","start","shutdown","complete","destroy"].map(op=>[i,op]));
const initial = ["absent","absent"];
const nextPhase = {
  absent:{create:"created"}, created:{start:"running",shutdown:"quiescing"},
  running:{shutdown:"quiescing"}, quiescing:{complete:"stopped"}, stopped:{destroy:"absent"}
};
function step(state,[i,op]) {
  const phase=nextPhase[state[i]][op];
  if(!phase)return null;
  return state.map((v,j)=>i===j?phase:v);
}
function harness() {
  const vm=new OresVM({maxTenants:2,maxWorkers:2});
  const handles=[null,null], history=[[],[]];
  let lastGeneration=0;
  function execute([i,op]) {
    const h=handles[i] ?? history[i].at(-1) ?? {tenantId:ids[i],generation:0};
    if(op==="create") {
      const fresh=vm.createIsolate({tenantId:ids[i]});
      assert.ok(fresh.generation>lastGeneration);
      lastGeneration=fresh.generation;
      assert.ok(Object.isFrozen(fresh));
      handles[i]=fresh;
    } else if(op==="start")vm.start(h);
    else if(op==="shutdown")vm.beginShutdown(h);
    else if(op==="complete")vm.completeShutdown(h);
    else if(op==="destroy") {
      vm.destroy(h); history[i].push(h); handles[i]=null;
    } else assert.fail("unknown model operation");
  }
  function observe(state) {
    for(let i=0;i<2;i++) {
      const h=handles[i];
      assert.equal(h!==null,state[i]!=="absent");
      if(h) {
        assert.deepEqual(vm.snapshot(h),{tenantId:ids[i],generation:h.generation,phase:state[i],activeWorkers:0,maxWorkers:1});
        assert.throws(()=>vm.snapshot({...h}),/stale or foreign isolate handle/);
      }
      for(const old of history[i])assert.throws(()=>vm.snapshot(old),/stale or foreign isolate handle/);
    }
  }
  return {execute,observe};
}

test("all reachable two-tenant lifecycle states refine host admission",()=>{
  const seen=new Map([[initial.join(","),{state:initial,path:[]}]]);
  const queue=[...seen.values()];
  let accepted=0,denied=0;
  for(const {state,path} of queue)for(const action of actions) {
    const h=harness();let observed=initial;
    for(const prior of path){h.execute(prior);observed=step(observed,prior);h.observe(observed);}
    const target=step(state,action);
    if(target===null) {
      assert.throws(()=>h.execute(action),{name:"Error",message:/^(duplicate tenant|stale or foreign isolate handle|invalid start phase|shutdown already started|isolate worker executions still active|isolate must stop before destruction)$/});
      h.observe(state);denied++;
    } else {
      h.execute(action);h.observe(target);accepted++;
      const key=target.join(",");
      if(!seen.has(key)){const entry={state:target,path:[...path,action]};seen.set(key,entry);queue.push(entry);}
    }
  }
  assert.equal(seen.size,25);assert.equal(accepted,60);assert.equal(denied,190);
});

test("destroyed handles and foreign handles never regain authority over reused tenant IDs",()=>{
  const vm=new OresVM({maxTenants:1,maxWorkers:1});
  const foreign=new OresVM({maxTenants:1,maxWorkers:1});
  const outsider=foreign.createIsolate({tenantId:"a"});
  const history=[];
  for(let cycle=0;cycle<8;cycle++) {
    const h=vm.createIsolate({tenantId:"a"});
    assert.equal(h.generation,cycle+1);
    assert.throws(()=>vm.createIsolate({tenantId:"b"}),/host tenant quota exceeded/);
    for(const stale of [outsider,...history]) {
      for(const op of ["snapshot","start","beginShutdown","completeShutdown","destroy"])
        assert.throws(()=>vm[op](stale),/stale or foreign isolate handle/);
    }
    vm.start(h);vm.beginShutdown(h);vm.completeShutdown(h);vm.destroy(h);
    history.push(h);
  }
  const fresh=vm.createIsolate({tenantId:"b"});
  assert.equal(fresh.generation,9);
  vm.beginShutdown(fresh);vm.completeShutdown(fresh);vm.destroy(fresh);
});
