// Research draft: Prototype async component resource handoff and cancellation semantics
// Wasm Component Model resource handles and async streams; abstract host state machine, no claim of WASI version support.
// Host-only finite oracle; NOT guest/compiler/runtime evidence or a general proof.
// Run: node spikes/research-component-resource-state-v1.mjs
// Wave 2: stronger finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 // Each offer has a fresh bounded abstract identity. Real resource IDs must be authenticated.
function run(events,maxGeneration=Number.MAX_SAFE_INTEGER){
  if(!Number.isSafeInteger(maxGeneration)||maxGeneration<0)throw Error("invalid model generation limit");
  let owner="guest",state="open",drops=0,epoch=0,pending=null;const receipts=[];
  for(const [op,id] of events){
    if(op==="offer"&&state==="open"&&epoch<maxGeneration){pending=++epoch;state="pending";receipts.push("offered:"+pending);}
    else if(op==="accept"&&state==="pending"&&id===pending){owner="host";state="accepted";pending=null;receipts.push("accepted");}
    else if(op==="cancel"&&state==="pending"&&id===pending){state="open";pending=null;receipts.push("cancelled");}
    else if(op==="drop"&&id===owner&&state!=="closed"&&state!=="pending"){state="closed";owner=null;drops++;receipts.push("dropped");}
    else receipts.push("rejected");
    if(!(drops<=1&&((state==="closed")===(owner===null))))throw Error("ownership/drop invariant");
  }
  return {owner,state,drops,epoch,pending,receipts};
}
function explore(candidate){
  let states=0,transitions=0;
  const table={open:{offer:["pending","offer"],drop:["closed","guest"]},pending:{accept:["accepted","ticket"],cancel:["open","ticket"]},accepted:{drop:["closed","host"]},closed:{}};
  for(let cap=0;cap<=4;cap++){
    const actions=[["offer"],["drop","guest"],["drop","host"],["drop",null],["drop","wrong"]];
    for(const op of ["accept","cancel"])
      for(const id of [-1,...Array.from({length:cap+2},(_,i)=>i),null,"1"])actions.push([op,id]);
    const queue=[{phase:"open",generation:0,trace:[]}],seen=new Set(["open:0"]);
    const fields=(phase,generation)=>({owner:phase==="closed"?null:phase==="accepted"?"host":"guest",state:phase,drops:Number(phase==="closed"),epoch:generation,pending:phase==="pending"?generation:null});
    function compare(actual,want,receipt,trace){
      for(const key of Object.keys(want))
        if(actual[key]!==want[key])throw Error("transition mismatch "+key+" "+JSON.stringify(trace));
      if(receipt!==undefined&&(actual.receipts.length!==trace.length||actual.receipts[trace.length-1]!==receipt))
        throw Error("transition mismatch receipt "+JSON.stringify(trace));
    }
    for(let pos=0;pos<queue.length;pos++){
      const {phase,generation,trace}=queue[pos];states++;
      compare(candidate(trace,cap),fields(phase,generation),undefined,trace);
      for(const event of actions){
        const [op,id]=event,rule=table[phase][op];
        let next=phase,gen=generation,receipt="rejected";
        if(rule&&(rule[1]==="offer"?generation<cap:rule[1]==="ticket"?id===generation:id===rule[1])){
          next=rule[0];
          if(op==="offer"){gen++;receipt="offered:"+gen;}
          else receipt={accept:"accepted",cancel:"cancelled",drop:"dropped"}[op];
        }
        const history=[...trace,event];
        compare(candidate(history,cap),fields(next,gen),receipt,history);transitions++;
        const key=next+":"+gen;
        if(!seen.has(key)){seen.add(key);queue.push({phase:next,generation:gen,trace:history});}
      }
    }
    if(seen.size!==4*cap+2)throw Error("reachable coverage mismatch cap="+cap);
  }
  return {states,transitions};
}
function verify(){
  const results=explore(run);
  if(results.states!==50||results.transitions!==1030)throw Error("coverage mismatch "+JSON.stringify(results));
  const mutations=["stale-accept","stale-cancel","pending-drop","generation-wrap","duplicate-drop"];
  for(const mutation of mutations){
    const mutant=(events,cap)=>{
      const result=run(events,cap);
      if(!events.length)return result;
      const prior=run(events.slice(0,-1),cap),[op,id]=events[events.length-1];
      if(result.receipts[result.receipts.length-1]!=="rejected")return result;
      let wrong=null;
      if(mutation==="stale-accept"&&prior.state==="pending"&&op==="accept"&&id!==prior.pending)wrong={owner:"host",state:"accepted",pending:null,receipt:"accepted"};
      if(mutation==="stale-cancel"&&prior.state==="pending"&&op==="cancel"&&id!==prior.pending)wrong={state:"open",pending:null,receipt:"cancelled"};
      if(mutation==="pending-drop"&&prior.state==="pending"&&op==="drop"&&id==="guest")wrong={state:"closed",owner:null,pending:null,drops:1,receipt:"dropped"};
      if(mutation==="generation-wrap"&&prior.state==="open"&&prior.epoch===cap&&cap>0&&op==="offer")wrong={state:"pending",epoch:1,pending:1,receipt:"offered:1"};
      if(mutation==="duplicate-drop"&&prior.state==="closed"&&op==="drop")wrong={drops:2,receipt:"dropped"};
      if(!wrong)return result;
      const {receipt,...changed}=wrong;
      return {...result,...changed,receipts:[...result.receipts.slice(0,-1),receipt]};
    };
    let detected=false;
    try{explore(mutant);}catch(error){if(!String(error.message).startsWith("transition mismatch"))throw error;detected=true;}
    if(!detected)throw Error("undetected mutation "+mutation);
  }
  return {...results,mutations:mutations.length};
}
 const a=run([["offer"],["cancel",1],["offer"],["accept",1],["cancel",1],["accept",2],["drop","guest"],["drop","host"],["drop","host"]]);
 check(a.drops===1&&a.receipts.slice(3,5).every(x=>x==="rejected")&&a.receipts[5]==="accepted","stale offer cannot settle successor");
 const b=run([["offer"],["drop","guest"],["cancel",1],["drop","guest"]]);check(b.drops===1&&b.receipts[1]==="rejected","pending pin");
 const c=run([["offer"],["accept",1],["cancel",1]]);check(c.owner==="host"&&c.receipts[2]==="rejected","committed transfer cannot revoke");
 const results=verify();
 console.log('RESOURCE_TRANSITION_REFERENCE_PASS '+JSON.stringify(results));
})();
console.log("host model assertions passed");
