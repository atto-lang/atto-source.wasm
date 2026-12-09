import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ownerPump} from "./owner-completion-adapter.mjs";
import {newRawPump} from "./owner-completion-js.mjs";
const MASK=(1n<<64n)-1n, EXPECTED="58e4eb32c7fc0937";
const mod=process.argv[2]?await WebAssembly.compile(await readFile(process.argv[2])):null;
function exercise(factory){
 let digest=14695981039346656037n,decisions=0;
 const mix=v=>{v=BigInt(v);for(let i=0n;i<8n;i++)digest=((digest^((v>>(i*8n))&255n))*1099511628211n)&MASK;};
 for(const cap of [1,2,4,8])for(const seed of [0n,(1n<<63n)-2n,MASK-3n,MASK])for(let trial=0;trial<8;trial++){
  let rng=(0x9e3779b9^cap^Math.imul(trial,0x45d9f3b))>>>0;
  const random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return rng>>>0;};
  let stamp=cap,sealed=false;
  const p=factory(cap,seed);
  const cells=Array.from({length:cap},(_,i)=>({phase:0,g:seed,stamp:cap-i,id:-1,value:0n})),ready=[],tickets=[];
  for(let step=0;step<512;step++){
   if(step===480){p.seal();sealed=true;}
   const op=random()%7,id=tickets.length?random()%tickets.length:0,value=(BigInt(random())<<32n)|BigInt(random());
   mix(op);mix(id);mix(value);
   if(op<2){
    const s=sealed?undefined:cells.filter(s=>s.phase===0&&s.g!==MASK).sort((a,b)=>b.stamp-a.stamp)[0];
    const actual=p.reserve();assert.equal(actual!==null,!!s);mix(actual!==null?1:0);
    if(s){s.phase=1;s.g++;s.id=tickets.length;}
    tickets.push(actual);
   }else if(op===2||op===3){
    const s=cells.find(s=>s.phase===1&&s.id===id);
    const actual=op===2?p.complete(tickets[id]??{},value):p.cancel(tickets[id]??{});
    assert.equal(actual,!!s);mix(actual?1:0);
    if(s){if(op===2){s.phase=2;s.value=value;ready.push(s);}else{s.phase=0;s.stamp=++stamp;}}
   }else{
    const s=ready.shift();let callbacks=0,delivered=0n;
    const actual=p.runOne(v=>{callbacks++;delivered=v;assert(s);assert.equal(v,s.value);assert.equal(p.runOne(()=>assert.fail("nested")),3);});
    assert.equal(actual,s?1:sealed&&cells.every(s=>s.phase===0)?2:0);
    assert.equal(callbacks,s?1:0);mix(actual);mix(delivered);
    if(s){s.phase=0;s.stamp=++stamp;}
   }
   decisions++;
  }
  p.seal();
  for(let id=0;id<tickets.length;id++){const s=cells.find(s=>s.phase===1&&s.id===id);assert.equal(p.cancel(tickets[id]??{}),!!s);if(s)s.phase=0;}
  while(ready.length){const s=ready.shift();assert.equal(p.runOne(v=>assert.equal(v,s.value)),1);s.phase=0;}
  assert.equal(p.runOne(()=>assert.fail("drained")),2);
 }
 assert.equal(decisions,65536);const hex=digest.toString(16).padStart(16,"0");assert.equal(hex,EXPECTED);return hex;
}
const factories=[["js",(n,s)=>ownerPump(newRawPump(),n,s)]];
if(mod)factories.push(["wasm",(n,s)=>ownerPump(new WebAssembly.Instance(mod).exports,n,s)]);
for(const [name,f] of factories)console.log("ATTO_OWNER_TRACE_V1_PASS engine="+name+" decisions=65536 digest="+exercise(f));
