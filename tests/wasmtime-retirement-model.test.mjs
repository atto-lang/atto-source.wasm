// Bounded reference model: not Wasmtime runtime execution or refinement.
import test from "node:test";
import assert from "node:assert/strict";
function explore(mutant="") {
  // Reference state: 0 absent, 1 running, 2 quiescing; three owner bits.
  // A generation is consumed on each admission, with bounded reuse.
  const init=[0,0,0,0,0,0];
  const actions=["admit","queue","receipt","worker","fault","shutdown","queue-done","receipt-done","worker-joined","cancel-worker","destroy","stale-completion"];
  const visited=new Map([[init.join(","),{s:init,trace:[]}]]);
  const work=[visited.values().next().value];
  let edges=0;
  const replace=(s,t,x)=>{const n=s.slice();n.splice(t*3,3,...x);return n};
  function step(s,t,a) {
    let [phase,gen,debt]=s.slice(t*3,t*3+3);
    if(a==="admit"&&phase===0&&gen<2) return replace(s,t,[1,gen+1,0]);
    if(phase===0)return s;
    if(phase===1&&["queue","receipt","worker"].includes(a))return replace(s,t,[phase,gen,debt|({"queue":1,"receipt":2,"worker":4}[a])]);
    if(a==="fault"&&phase===1) return replace(s,t,[(!debt||mutant==="drop-on-fault")?0:mutant==="no-fence"?1:2,gen,mutant==="drop-on-fault"?0:debt]);
    if(a==="shutdown")return replace(s,t,[2,gen,debt]);
    if(["queue-done","receipt-done","worker-joined"].includes(a))return replace(s,t,[phase,gen,debt&~({"queue-done":1,"receipt-done":2,"worker-joined":4}[a])]);
    if(a==="cancel-worker"&&mutant==="cancel-is-join")return replace(s,t,[phase,gen,debt&~4]);
    if(a==="stale-completion"&&mutant==="stale-receipt")return replace(s,t,[phase,gen,debt&~2]);
    if(a==="destroy"&&phase===2&&(!debt||mutant==="ignore-debt"))return replace(s,t,[0,gen,mutant==="ignore-debt"?0:debt]);
    return s;
  }
  for(let i=0;i<work.length;i++){
    const {s,trace}=work[i];
    for(let t=0;t<2;t++)for(const a of actions){
      const n=step(s,t,a);edges++;
      const [phase,gen,debt]=s.slice(t*3,t*3+3),[np,ng,nd]=n.slice(t*3,t*3+3);
      const cleared=debt&~nd,added=nd&~debt;
      const allowedClear={"queue-done":1,"receipt-done":2,"worker-joined":4}[a]||0;
      const allowedAdd=phase===1?({"queue":1,"receipt":2,"worker":4}[a]||0):0;
      let err=null;
      if(n.slice((1-t)*3,(1-t)*3+3).join()!==s.slice((1-t)*3,(1-t)*3+3).join())err="sibling changed";
      else if(np===0&&nd!==0)err="absent with debt";
      else if(cleared&~allowedClear)err="ownership discarded without completion";
      else if(added&~allowedAdd)err="admitted outside running phase";
      else if(a==="fault"&&phase===1&&np!==(debt?2:0))err="fault did not fence or retire";
      else if(a==="destroy"&&phase!==0&&np===0&&(phase!==2||debt!==0))err="premature destruction";
      else if(ng!==gen&&(a!=="admit"||phase!==0||ng!==gen+1))err="generation mismatch";
      if(err)return {error:err,trace:[...trace,[t,a]],before:s,after:n};
      const key=n.join(",");
      if(!visited.has(key)){const node={s:n,trace:[...trace,[t,a]]};visited.set(key,node);work.push(node)}
    }
  }
  return {states:visited.size,edges};
}

test("bounded two-tenant ownership retirement and stale-generation controls", () => {
  const result = explore();
  assert.deepEqual(result, {"states":1225,"edges":29400});
  for (const mutant of ["drop-on-fault","no-fence","cancel-is-join","stale-receipt","ignore-debt"]) {
    const counterexample = explore(mutant);
    assert.ok(counterexample.error, mutant);
    console.log(mutant, JSON.stringify(counterexample));
  }
  console.log(JSON.stringify(result));
});
