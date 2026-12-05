// Research draft: Prototype async component resource handoff and cancellation semantics
// Wasm Component Model resource handles and async streams; abstract host state machine, no claim of WASI version support.
// Host-only finite oracle; NOT guest/compiler/runtime evidence or a general proof.
// Run: node spikes/research-component-resource-state-v1.mjs
(function suite(){
 const check=(v,m)=>{if(!v)throw Error(m)};
 function run(events){let owner="guest",state="open",drops=0;const receipts=[];for(const e of events){if(e==="offer"&&state==="open"){state="pending";receipts.push("pending");}else if(e==="accept"&&state==="pending"){state="accepted";owner="host";receipts.push("accepted");}else if(e==="cancel"&&state==="pending"){state="open";receipts.push("cancelled");}else if(e==="drop:"+owner&&state!=="closed"&&state!=="pending"){state="closed";owner=null;drops++;receipts.push("dropped");}else receipts.push("rejected");}return {owner,state,drops,receipts};}
 const a=run(["offer","cancel","accept","drop:guest","drop:guest"]);check(a.drops===1&&a.state==="closed"&&a.receipts[2]==="rejected","cancel before commit");
 const b=run(["offer","accept","cancel","drop:guest","drop:host"]);check(b.drops===1&&b.receipts[2]==="rejected"&&b.receipts[3]==="rejected","accepted transfer irreversible");
 check(run(["offer","drop:guest"]).drops===0,"pending pin");
})();
console.log("host model assertions passed");
