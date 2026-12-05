// Fixed per-slot backing for the trusted single-agent host ledger.
// Physical storage is preallocated and retained for the lifetime of this bank.
// Releasing a lease scrubs and logically reclaims its extent, not OS memory.
// No backing view, buffer, pointer, or WebAssembly.Memory escapes.
import {createMultiPoolReservationLedger} from './multi-pool-reservation-ledger-v1.mjs';
const {isArray}=Array, {isSafeInteger}=Number;
const freeze=Object.freeze, create=Object.create, define=Object.defineProperty;
const NativeArray=Array, NativeBytes=Uint8Array, NativeBuffer=ArrayBuffer;
const NativeMemory=WebAssembly.Memory, Range=RangeError;
const LIMIT=16*1024*1024;
const fill=Function.call.bind(Uint8Array.prototype.fill);
const sizeOk=x=>isSafeInteger(x)&&x>=0&&x<=LIMIT;
export function createScopedBackingBank(capacities, slots=2, mode='array-buffer'){
 if(!isArray(capacities)||!isSafeInteger(slots)||slots<1||slots>65536||
    (mode!=='array-buffer'&&mode!=='linear-memory'))throw new Range('bank dimensions');
 const pools=capacities.length;
 if(!isSafeInteger(pools)||pools<1||pools>64||pools*slots>1048576)throw new Range('bank dimensions');
 const caps=new NativeArray(pools),offsets=new NativeArray(pools);
 let stride=0;
 for(let p=0;p<pools;p++){
  const n=capacities[p];if(!sizeOk(n)||n>LIMIT-stride)throw new Range('pool capacity');
  define(caps,p,{__proto__:null,value:BigInt(n)});
  define(offsets,p,{__proto__:null,value:stride});
  stride+=n;
 }
 if(stride>Math.floor(LIMIT/slots))throw new Range('bank extent');
 const extent=stride*slots,pages=Math.ceil(extent/65536);
 const memory=mode==='linear-memory'?new NativeMemory({initial:pages,maximum:pages}):null;
 const bytes=new NativeBytes(memory===null?new NativeBuffer(extent):memory.buffer);
 const ledger=createMultiPoolReservationLedger(caps,slots);
 const active=new NativeArray(slots),lengths=new Uint32Array(pools*slots);
 for(let s=0;s<slots;s++)define(active,s,{__proto__:null,value:null,writable:true});
 let closed=false;
 function locate(token){
  if(token===null||typeof token!=='object')return -1;
  for(let s=0;s<slots;s++)if(active[s]===token)return s;
  return -1;
 }
 function address(token,p,offset){
  const s=locate(token);
  if(s<0||!isSafeInteger(p)||p<0||p>=pools||!isSafeInteger(offset)||offset<0||offset>=lengths[s*pools+p])
   throw new Range('inactive lease or extent');
  return s*stride+offsets[p]+offset;
 }
 return freeze({
  reserve(request){
   if(!isArray(request)||request.length!==pools)return null;
   // All external getters run before choosing a slot or inspecting closed state.
   const staged=new NativeArray(pools);
   for(let p=0;p<pools;p++){
    const n=request[p];if(n!==null&&!sizeOk(n))return null;
    define(staged,p,{__proto__:null,value:n===null?null:BigInt(n)});
   }
   if(closed)return null;
   let s=0;while(s<slots&&active[s]!==null)s++;
   if(s===slots)return null;
   const token=ledger.reserve(staged);
   if(token===null)return null;
   // All backing is already allocated and initially zero; no fallible native
   // allocation or user callbacks between debit and publication.
   for(let p=0;p<pools;p++)lengths[s*pools+p]=Number(staged[p]??0n);
   active[s]=token;return token;
  },
  read(token,p,offset){return bytes[address(token,p,offset)];},
  write(token,p,offset,value){
   if(!isSafeInteger(value)||value<0||value>255)throw new Range('byte');
   bytes[address(token,p,offset)]=value;
  },
  release(token){
   const s=locate(token);if(s<0)return false;
   for(let p=0;p<pools;p++){
    const base=s*stride+offsets[p],i=s*pools+p;
    fill(bytes,0,base,base+lengths[i]);lengths[i]=0;
   }
   // Full charge remains until every active extent has been scrubbed.
   if(!ledger.acknowledgeReclaim(token)){closed=true;throw new Error('ledger settlement invariant');}
   active[s]=null;return true;
  },
  close(){closed=true;}, // deny new leases; existing owners explicitly drain.
  snapshot(){return ledger.snapshot();},
  backingBytes(){return bytes.byteLength;},
  isDrained(){for(let s=0;s<slots;s++)if(active[s]!==null)return false;return true;}
 });
}
