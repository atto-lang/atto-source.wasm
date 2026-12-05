// Trusted opt-in host for Rust's emitted --growing-array-host-backed-v1 ABI.
// Not a general sandbox or arbitrary Wasm validator: callers supply an artifact
// from the qualified compiler/profile. No caller callback, memory or instance
// escapes. One fixed physical backing page is retained for logical reuse.
import {createMultiPoolReservationLedger} from './multi-pool-reservation-ledger-v1.mjs';
const Memory=WebAssembly.Memory,Instance=WebAssembly.Instance,Module=WebAssembly.Module;
const imports=Module.imports,exportsOf=Module.exports;
const Bytes=Uint8Array,freeze=Object.freeze,safe=Number.isSafeInteger;
const fill=Function.call.bind(Uint8Array.prototype.fill);
const expectedImports=['atto:print_i64:function','atto:print_newline:function','atto:sequence_heap32_budget:global','atto:sequence_heap32_memory:memory'];
const expectedExports=['main:function','__atto_sequence_run:function'];
function matches(actual,expected){
 return actual.length===expected.length&&actual.every((v,i)=>v===expected[i]);
}
export function createGrowingArrayGuestRunner(logicalCapacity=248){
 if(!safe(logicalCapacity)||logicalCapacity<0||logicalCapacity>248)throw new RangeError('logical capacity');
 const ledger=createMultiPoolReservationLedger([1n,BigInt(logicalCapacity)],1);
 const memory=new Memory({initial:1,maximum:1});
 let closed=false,busy=false;
 return freeze({
  run(module,budget,index=0n){
   // Validate artifact ABI shape before touching ledger; this does not establish
   // compiler provenance or validate guest instruction semantics.
   if(closed||busy||!safe(budget)||budget<8||budget>248||
      typeof index!=='bigint'||index<-(1n<<63n)||index>(1n<<63n)-1n)return null;
   if(!matches(imports(module).map(x=>x.module+':'+x.name+':'+x.kind),expectedImports)||
      !matches(exportsOf(module).map(x=>x.name+':'+x.kind),expectedExports))return null;
   const receipt=ledger.reserve([1n,BigInt(budget)]);
   if(receipt===null)return null;
   busy=true;
   // Only trusted compiler output; refresh view after possible grow(0) detach.
   try{
    let pending=null,lines=[];
    const atto={sequence_heap32_budget:budget,sequence_heap32_memory:memory,
     print_i64(v){if(typeof v!=='bigint'||pending!==null||lines.length>=32)throw new Error('output ABI');pending=v;},
     print_newline(){if(pending===null)throw new Error('output ABI');lines.push(pending.toString());pending=null;}
    };
    const guest=new Instance(module,{atto});
    const status=guest.exports.__atto_sequence_run(index);
    if(pending!==null||!(status===0||status===10||status===12))throw new Error('guest status ABI');
    // For compiler-generated normal/checked returns the guest itself scrubs.
    // Check before the host scrub so regressions cannot be masked by cleanup.
    const view=new Bytes(memory.buffer);
    if(view.length!==65536||view.some(v=>v!==0))throw new Error('guest scrub invariant');
    return freeze({status,lines:freeze(lines)});
   }finally{
    // Even a throwing guest must never return a dirty page to the pool.
    // If clearing or accounting fails, retain busy/charge and close admission.
    try{
     fill(new Bytes(memory.buffer),0);
     if(!ledger.acknowledgeReclaim(receipt))throw new Error('guest reclaim invariant');
     busy=false;
    }catch(error){closed=true;throw error;}
   }
  },
  close(){closed=true;},
  snapshot(){return ledger.snapshot();},
  backingBytes(){return memory.buffer.byteLength;}
 });
}
