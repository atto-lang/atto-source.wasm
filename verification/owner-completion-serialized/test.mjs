import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ownerPump} from "./owner-completion-adapter.mjs";
import {newRawPump} from "./owner-completion-js.mjs";
const path=process.argv[2];
const mod=path?await WebAssembly.compile(await readFile(path)):null;
const factories=[["js",()=>newRawPump()]];
if(mod)factories.push(["wasm",()=>new WebAssembly.Instance(mod).exports]);
const END=(1n<<64n)-1n;
function exercise(raw){
 const p=(n,seed=0n)=>ownerPump(raw(),n,seed);
 const reserve=q=>{const t=q.reserve();assert(t);return t};
 const no=()=>assert.fail("unexpected callback");
 let a=p(1),b=p(1),t=reserve(a),u=reserve(b);
 assert(!b.cancel(t)&&!a.complete(u,1n)&&!a.cancel({}));assert(a.cancel(t));assert(b.cancel(u));
 let next=reserve(a);assert(!a.complete(t,1n));assert(a.complete(next,42n));assert(!a.cancel(next));
 assert.equal(a.runOne(v=>{assert.equal(v,42n);assert.equal(a.reserve(),null);assert.equal(a.runOne(no),3)}),1);
 next=reserve(a);assert(a.complete(next,5n));assert.throws(()=>a.runOne(()=>{throw Error("callback")}),/callback/);
 next=reserve(a);a.seal();assert.equal(a.reserve(),null);assert.equal(a.runOne(no),0);assert(a.complete(next,7n));assert.equal(a.runOne(v=>assert.equal(v,7n)),1);assert.equal(a.runOne(no),2);
 for(const seed of [(1n<<63n)-2n,END-1n,END]){
  const q=p(1,seed);
  if(seed===END){assert.equal(q.reserve(),null)}else if(seed===END-1n){let z=reserve(q);assert(q.complete(z,END));assert.equal(q.runOne(v=>assert.equal(v,END)),1);assert.equal(q.reserve(),null)}else{
   for(let i=0;i<3;i++){const z=reserve(q);assert(q.cancel(z))}
  }
  q.seal();assert.equal(q.runOne(no),2);
 }
 const q=p(64);let old=[];
 for(let round=0;round<1024;round++){
  const tickets=Array.from({length:64},()=>reserve(q));assert.equal(q.reserve(),null);
  for(const z of old){assert(!q.complete(z,99n)&&!q.cancel(z))}
  for(let i=0;i<64;i++)assert(i%2===0?q.cancel(tickets[i]):q.complete(tickets[i],BigInt(i)));
  for(let i=1;i<64;i+=2)assert.equal(q.runOne(v=>assert.equal(v,BigInt(i))),1);
  old=tickets;
 }
 q.seal();assert.equal(q.runOne(no),2);
 const c=p(8);
 for(let round=0;round<2500;round++){
  const ts=Array.from({length:8},()=>reserve(c));
  for(let i=7;i>=0;i--)assert(c.complete(ts[i],BigInt(round*8+i)));
  for(let i=7;i>=0;i--)assert.equal(c.runOne(v=>assert.equal(v,BigInt(round*8+i))),1);
 }
 c.seal();assert.equal(c.runOne(no),2);
}
for(const [name,f] of factories){exercise(f);console.log("OWNER_SERIALIZED_PASS engine="+name+" reservations=65536 completions=20000 boundary_cases=3")}
