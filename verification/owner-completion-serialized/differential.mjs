import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ownerPump} from "./owner-completion-adapter.mjs";
import {newRawPump} from "./owner-completion-js.mjs";
const END=(1n<<64n)-1n;
const mod=process.argv[2]?await WebAssembly.compile(await readFile(process.argv[2])):null;
// Independent, slow object-ledger oracle. No ready ring or free-index stack.
// A monotonically increasing release stamp defines the same LIFO policy.
function oracle(n,seed,mutant=""){
 let tick=n;
 const slots=Array.from({length:n},(_,i)=>({g:seed,phase:"free",stamp:n-i,value:0n,ticket:null}));
 const ready=[];
 let sealed=false,active=false;
 return {
  reserve(){
   if(sealed&&mutant!=="late-admission")return null;
   const slot=slots.filter(s=>s.phase==="free"&&(s.g!==END||mutant==="retired-reuse")).sort((a,b)=>b.stamp-a.stamp)[0];
   if(!slot)return null;
   slot.g=BigInt.asUintN(64,slot.g+1n);slot.phase="reserved";
   return slot.ticket=Object.freeze({});
  },
  complete(t,v){const s=slots.find(s=>s.ticket===t&&s.phase==="reserved");if(!s)return false;s.phase="ready";s.value=v;ready.push(s);return true},
  cancel(t){const s=slots.find(s=>s.ticket===t&&s.phase==="reserved");if(!s)return false;s.phase="free";s.ticket=null;s.stamp=++tick;return true},
  seal(){sealed=true},
  runOne(f){
   if(active)return 3;
   if(!ready.length)return sealed&&slots.every(s=>s.phase==="free")?2:0;
   const s=mutant==="lifo"?ready.pop():ready.shift();s.phase="running";active=true;
   try{f(s.value)}finally{s.phase="free";s.ticket=null;s.stamp=++tick;active=false}
   return 1;
  }
 };
}
function exercise(factory){
 let decisions=0;
 for(const capacity of [1,2,4,8])
 for(const seed of [0n,(1n<<63n)-2n,END-3n,END])
 for(let trial=0;trial<8;trial++){
  const p=[factory(capacity,seed),oracle(capacity,seed)];
  const tickets=[[],[]];
  let rng=(0x9e3779b9^capacity^(trial*0x45d9f3b))>>>0;
  const random=()=>{rng^=rng<<13;rng^=rng>>>17;rng^=rng<<5;return rng>>>0};
  const check=(a,b)=>{decisions++;assert.deepEqual(a,b,{capacity,seed:String(seed),trial})};
  function reserve(){
   const out=p.map((q,i)=>{const t=q.reserve();tickets[i].push(t);return t!==null});
   check(...out);
  }
  function settle(op,id,v){
   check(...p.map((q,i)=>q[op](tickets[i][id]??{},v)));
  }
  function run(throwing,nested){
   const out=p.map(q=>{
    const values=[];
    try{
     const r=q.runOne(v=>{
      values.push(String(v));
      if(nested){values.push(q.runOne(()=>assert.fail("nested")));const t=q.reserve();values.push(t!==null);if(t)values.push(q.cancel(t))}
      if(throwing)throw Error("expected callback");
     });
     return [r,values];
    }catch(e){if(e.message!=="expected callback")throw e;return ["throw",values]}
   });
   check(...out);
  }
  // Deterministic prefix forces full capacity, reverse settlement and FIFO.
  for(let i=0;i<capacity+1;i++)reserve();
  for(let i=capacity-1;i>=0;i--)settle("complete",i,BigInt(i));
  for(let i=0;i<capacity+1;i++)run(false,true);
  for(let i=0;i<512;i++){
   const op=random()%7,id=tickets[0].length?random()%tickets[0].length:0,v=(BigInt(random())<<32n)|BigInt(random());
   if(i===480){p.forEach(q=>q.seal());continue}
   if(op<2)reserve();
   else if(op===2)settle("complete",id,v);
   else if(op===3)settle("cancel",id,v);
   else run(op===4,op===5);
  }
  p.forEach(q=>q.seal());
  for(let i=0;i<tickets[0].length;i++)settle("cancel",i,0n);
  for(let i=0;i<capacity+1;i++)run(false,true);
  check(...p.map(q=>q.runOne(()=>assert.fail("drained"))));
 }
 return decisions;
}
const factories=[["js",(n,s)=>ownerPump(newRawPump(),n,s)]];
if(mod)factories.push(["wasm",(n,s)=>ownerPump(new WebAssembly.Instance(mod).exports,n,s)]);
for(const [name,f] of factories)console.log("OWNER_DIFFERENTIAL_PASS engine="+name+" decisions="+exercise(f));
for(const mutant of ["late-admission","retired-reuse","lifo"]){
 let detected=false;try{exercise((n,s)=>oracle(n,s,mutant))}catch(e){if(e.code!=="ERR_ASSERTION")throw e;detected=true}
 assert(detected,mutant);
}
console.log("OWNER_DIFFERENTIAL_CONTROLS_PASS mutants=3");
