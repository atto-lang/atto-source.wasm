import test from 'node:test';
import assert from 'node:assert/strict';

function verifyCounterDomain() {
  // Two serialized tenants; queue, external and worker debt each in [0,2].
  // No replacement, authentication, physical cleanup or unbounded liveness claim.
  const capacity=2, initial=[0,0,0,0,0,0,0,0];
  const actions=["add0","add1","add2","clear0","clear1","clear2","fault","shutdown","destroy"];
  const key=s=>s.join(",");
  function transition(s,tenant,action,omit=-1) {
    const t=s.slice(),i=4*tenant,phase=t[i],debt=t.slice(i+1,i+4);
    const drained=debt.every((v,j)=>j===omit||v===0);
    if(action.startsWith("add")) {const j=Number(action.slice(3));if(phase===0&&debt[j]<capacity)t[i+1+j]++;}
    else if(action.startsWith("clear")) {const j=Number(action.slice(5));if(phase!==2&&debt[j]>0)t[i+1+j]--;}
    else if(action==="fault"&&phase===0)t[i]=drained?2:1;
    else if(action==="shutdown"&&phase===0)t[i]=1;
    else if(action==="destroy"&&phase===1&&drained)t[i]=2;
    return t;
  }
  function check(s,t,tenant,action) {
    const i=4*tenant,k=4*(1-tenant),p=s[i],q=t[i];
    const before=s.slice(i+1,i+4),after=t.slice(i+1,i+4);
    const sum=before.reduce((a,b)=>a+b,0),d=after.reduce((a,b)=>a+b,0);
    for(let j=0;j<4;j++)if(s[k+j]!==t[k+j])throw Error("peer changed");
    if(![0,1,2].includes(q)||after.some(v=>!Number.isInteger(v)||v<0||v>capacity))throw Error("domain");
    if(q===2&&d!==0)throw Error("removed with debt");
    if(p===2&&(q!==2||d!==0))throw Error("resurrection");
    if(p===1&&q===0)throw Error("admission reopened");
    let delta=0;
    for(let j=0;j<3;j++){
      const expected=action===`add${j}`&&p===0&&before[j]<capacity?1:
        action===`clear${j}`&&p!==2&&before[j]>0?-1:0;
      if(after[j]-before[j]!==expected)throw Error("per-category conservation");
      delta+=expected;
    }
    if(d!==sum+delta)throw Error("total conservation");
    const expectedPhase=action==="fault"&&p===0?(sum===0?2:1):
      action==="shutdown"&&p===0?1:action==="destroy"&&p===1&&sum===0?2:p;
    if(q!==expectedPhase)throw Error("wrong phase");
  }
  const states=[initial],seen=new Set([key(initial)]);let edges=0,retainedFaults=0,blockedDestroy=0,partialCompletions=0,capacityRejects=0;
  for(let n=0;n<states.length;n++)for(let i=0;i<2;i++)for(const a of actions){
    const s=states[n],t=transition(s,i,a);check(s,t,i,a);edges++;
    const j=i*4,p=s[j],debt=s.slice(j+1,j+4),sum=debt.reduce((x,y)=>x+y,0);
    retainedFaults+=Number(a==="fault"&&p===0&&sum>0);
    blockedDestroy+=Number(a==="destroy"&&p===1&&sum>0);
    partialCompletions+=Number(a.startsWith("clear")&&p!==2&&debt[Number(a.slice(5))]===2);
    capacityRejects+=Number(a.startsWith("add")&&p===0&&debt[Number(a.slice(3))]===capacity);
    const k=key(t);if(!seen.has(k)){seen.add(k);states.push(t);}
  }
  const omissions=[];
  for(let bit=0;bit<3;bit++){let witnesses=0;for(const s of states)for(let i=0;i<2;i++)for(const a of ["fault","destroy"]){try{check(s,transition(s,i,a,bit),i,a);}catch{witnesses++;}}if(!witnesses)throw Error("undetected omission");omissions.push(witnesses);}
  // Negative control: treating a completion as clearing an entire category.
  let collapsedCompletionWitnesses=0;
  for(const s of states)for(let i=0;i<2;i++)for(let j=0;j<3;j++){
    const a=`clear${j}`,t=transition(s,i,a);if(s[i*4]!==2&&s[i*4+j+1]===2){t[i*4+j+1]=0;try{check(s,t,i,a);}catch{collapsedCompletionWitnesses++;}}
  }
  if(collapsedCompletionWitnesses!==partialCompletions)throw Error("collapsed completion controls");
  return {states:seen.size,edges,retainedFaults,blockedDestroy,partialCompletions,capacityRejects,omissions,collapsedCompletionWitnesses};
}

test('two-tenant bounded ownership counter retirement abstraction', () => {
  const result = verifyCounterDomain();
  assert.deepEqual(result, {"states":3025,"edges":54450,"retainedFaults":2860,"blockedDestroy":2860,"partialCompletions":5940,"capacityRejects":2970,"omissions":[440,440,440],"collapsedCompletionWitnesses":5940});
  console.log(JSON.stringify(result));
});
