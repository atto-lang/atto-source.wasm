import test from 'node:test';
import assert from 'node:assert/strict';

function verifyRetirementModel() {
  // Each tenant: phase 0 running, 1 quiescing, 2 removed; mask bits
  // 1 durable queue, 2 external owner, 4 socket worker. This abstracts each
  // debt category to a boolean and assumes trusted completion observations.
  const actions=["add1","add2","add4","clear1","clear2","clear4","fail","shutdown","destroy"];
  const initial=[0,0,0,0], key=s=>s.join(",");
  function step(s,i,a,omit=0) {
    const x=s.slice(),j=i*2,p=x[j],d=x[j+1],drained=(d&~omit)===0;
    if(a.startsWith("add")){if(p===0)x[j+1]|=Number(a.slice(3));}
    else if(a.startsWith("clear")){if(p!==2)x[j+1]&=~Number(a.slice(5));}
    else if(a==="fail"&&p===0)x[j]=drained?2:1;
    else if(a==="shutdown"&&p===0)x[j]=1;
    else if(a==="destroy"&&p===1&&drained)x[j]=2;
    return x;
  }
  function check(s,t,i,a) {
    const j=i*2,k=(1-i)*2,p=s[j],d=s[j+1],np=t[j],nd=t[j+1];
    if(t[k]!==s[k]||t[k+1]!==s[k+1])throw Error("peer mutation");
    if(np===2&&nd!==0)throw Error("removed with debt");
    if(p===2&&(np!==2||nd!==0))throw Error("removed state resurrected");
    if(p===1&&np===0)throw Error("admission reopened");
    if(p===1&&a.startsWith("add")&&nd!==d)throw Error("quiescing admission");
    if(a==="fail"&&p===0&&np!==(d===0?2:1))throw Error("wrong fault retirement");
    if(a==="destroy"&&p===1&&np!==(d===0?2:1))throw Error("wrong destruction");
  }
  const queue=[initial],seen=new Set([key(initial)]);let edges=0,retainedFaults=0,blockedDestroy=0;
  for(let n=0;n<queue.length;n++)for(let i=0;i<2;i++)for(const a of actions) {
    const s=queue[n],t=step(s,i,a);check(s,t,i,a);edges++;
    const j=i*2;
    retainedFaults+=Number(a==="fail"&&s[j]===0&&s[j+1]!==0);
    blockedDestroy+=Number(a==="destroy"&&s[j]===1&&s[j+1]!==0);
    const k=key(t);if(!seen.has(k)){seen.add(k);queue.push(t);}
  }
  const witnesses=[];
  for(const bit of [1,2,4]){
    let count=0;
    for(const s of queue)for(let i=0;i<2;i++)for(const a of ["fail","destroy"]){
      try{check(s,step(s,i,a,bit),i,a);}catch{count++;}
    }
    if(!count)throw Error("undetected omission "+bit);witnesses.push(count);
  }
  return {states:seen.size,edges,retainedFaults,blockedDestroy,omissionWitnesses:witnesses};
}

test('two-tenant ownership retirement finite abstraction', () => {
  const result = verifyRetirementModel();
  assert.deepEqual(result, {"states":289,"edges":5202,"retainedFaults":238,"blockedDestroy":238,"omissionWitnesses":[68,68,68]});
  console.log(JSON.stringify(result));
});
