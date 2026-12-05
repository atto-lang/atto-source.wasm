// Research draft: Prototype async component resource handoff and cancellation semantics
// Wasm Component Model resource handles and async streams; abstract host state machine, no claim of WASI version support.
// Host-only finite oracle; NOT guest/compiler/runtime evidence or a general proof.
// Run: node spikes/research-component-resource-state-v1.mjs
// Wave 2: stronger finite model and regression assertions; not guest evidence.
(function suite(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 // Each offer has a fresh bounded abstract identity. Real resource IDs must be authenticated.
 function run(events){let owner="guest",state="open",drops=0,epoch=0,pending=null;const receipts=[];
 for(const [op,id] of events){if(op==="offer"&&state==="open"&&epoch<Number.MAX_SAFE_INTEGER){pending=++epoch;state="pending";receipts.push("offered:"+pending);}
 else if(op==="accept"&&state==="pending"&&id===pending){owner="host";state="accepted";pending=null;receipts.push("accepted");}
 else if(op==="cancel"&&state==="pending"&&id===pending){state="open";pending=null;receipts.push("cancelled");}
 else if(op==="drop"&&id===owner&&state!=="closed"&&state!=="pending"){state="closed";owner=null;drops++;receipts.push("dropped");}
 else receipts.push("rejected");
 check(drops<=1&&((state==="closed")===(owner===null)),"ownership/drop invariant");
 }return {owner,state,drops,receipts};}
 const a=run([["offer"],["cancel",1],["offer"],["accept",1],["cancel",1],["accept",2],["drop","guest"],["drop","host"],["drop","host"]]);
 check(a.drops===1&&a.receipts.slice(3,5).every(x=>x==="rejected")&&a.receipts[5]==="accepted","stale offer cannot settle successor");
 const b=run([["offer"],["drop","guest"],["cancel",1],["drop","guest"]]);check(b.drops===1&&b.receipts[1]==="rejected","pending pin");
 const c=run([["offer"],["accept",1],["cancel",1]]);check(c.owner==="host"&&c.receipts[2]==="rejected","committed transfer cannot revoke");
})();
console.log("host model assertions passed");
