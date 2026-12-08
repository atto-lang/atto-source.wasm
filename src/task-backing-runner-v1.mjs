// Trusted compiler artifacts only; no general Wasm sandbox or OS reclamation claim.
// The complete fixed 16-page backing is charged before allocation/instantiation.
// Single-agent synchronous turns; external timer delivery is via opaque one-use tickets.
import {createMultiPoolReservationLedger} from './multi-pool-reservation-ledger-v1.mjs';
const pages=16, bytes=pages*65536;
const freeze=Object.freeze, fill=Function.call.bind(Uint8Array.prototype.fill);
const methods=['atto_task_main','atto_task_resume','atto_task_request','atto_task_result','atto_task_close'];
function marker(m,n){const a=WebAssembly.Module.customSections(m,n);return a.length===1&&a[0].byteLength===1&&new Uint8Array(a[0])[0]===1;}
function admitted(m){
 if(!(m instanceof WebAssembly.Module)||!marker(m,'atto.task.v1')||!marker(m,'atto.task.host_backing.v1'))return false;
 const i=WebAssembly.Module.imports(m),e=WebAssembly.Module.exports(m);
 return i.length===1&&i[0].module==='atto'&&i[0].name==='task_backing_memory'&&i[0].kind==='memory'
  &&e.length===6&&methods.every(n=>e.some(x=>x.name===n&&x.kind==='function'))&&e.some(x=>x.name==='panic_code'&&x.kind==='global');
}
export function createTaskBackingRunner(maxTasks=2){
 if(!Number.isSafeInteger(maxTasks)||maxTasks<1||maxTasks>16)throw new RangeError('task capacity');
 const ledger=createMultiPoolReservationLedger([BigInt(pages*maxTasks)],maxTasks);
 return freeze({
  open(module){
   if(!admitted(module))return null;
   let mem=null,x=null,handle=null,token=null,state='new',turns=0,receipt=null;
   function retire(terminal){
    // No guest reference or exported memory is exposed. A trapped instance
    // cannot be resumed. Scrub before dropping references and refund.
    token=null;state='quarantined';
    if(mem!==null){const view=new Uint8Array(mem.buffer);if(view.length!==bytes)throw Error('backing extent');fill(view,0);}
    x=null;mem=null;handle=null;
    if(!ledger.acknowledgeReclaim(receipt))throw Error('backing settlement');
    receipt=null;state=terminal;
   }
   function close(terminal){
    try{x.atto_task_close(handle);}
    catch(e){retire('trapped');throw e;}
    retire(terminal);
   }
   function run(){
    state='running';token=null;
    try{
     if(++turns>256){close('cancelled');return freeze({status:'limit'});}
     const status=x.atto_task_resume(handle,0n);
     if(status===0){const value=x.atto_task_result(handle);close('done');return freeze({status:'done',value});}
     if(status!==5&&status!==6)throw Error('unsupported task step');
     const delay=status===5?x.atto_task_request(handle):0n;
     if(delay<0n||delay>60000n)throw Error('timer range');
     token=freeze(Object.create(null));state='pending';
     return freeze({status:'pending',delay,ticket:token});
    }catch(e){if(state==='running')retire('trapped');throw e;}
   }
   const owner=freeze({
    start(){return state==='new'?run():null;},
    resume(ticket){return state==='pending'&&ticket===token?run():null;},
    stop(){if(state!=='new'&&state!=='pending')return false;close('cancelled');return true;},
    state(){return state;},
    // Returns only an aggregate observation, never the backing or address.
    backingNonzero(){if(state!=='pending')return false;return new Uint8Array(mem.buffer).some(v=>v!==0);}
   });
   receipt=ledger.reserve([BigInt(pages)]);if(receipt===null)return null;
   try{mem=new WebAssembly.Memory({initial:pages,maximum:pages});x=new WebAssembly.Instance(module,{atto:{task_backing_memory:mem}}).exports;handle=x.atto_task_main();return owner;}
   catch(e){retire('trapped');throw e;}
  },
  snapshot(){return ledger.snapshot();}
 });
}
