// Trusted single-agent host; actual fixed backing, no raw token escapes.
// STOP seals admission, existing execution/read leases drain. No forced
// cancellation of JS promises: an unsettled callback deliberately retains debt.
import {createScopedBackingBank} from './multi-pool-scoped-backing-v1.mjs';
const freeze=Object.freeze;
export function createContinuationBackingBank(capacities,slots=2,mode='array-buffer'){
 const bank=createScopedBackingBank(capacities,slots,mode);
 return freeze({
  open(request){
   let token=null,stopped=false,retired=false,quarantined=false,readers=0,writing=false;
   function drain(){
    if(!stopped||retired||quarantined||readers!==0||writing)return;
    try{if(!bank.release(token))throw new Error('backing retirement invariant');retired=true;token=null;}
    catch(e){quarantined=true;throw e;}
   }
   function lease(write){
    let active=true;
    const access=()=>{if(!active||retired||quarantined)throw new Error('inactive backing lease');};
    const result=freeze({
     read(p,i){access();return bank.read(token,p,i);},
     ...(write?{write(p,i,v){access();bank.write(token,p,i,v);}}:{}),
     close(){if(!active)return false;active=false;if(write)writing=false;else readers--;drain();return true;}
    });
    if(write)writing=true;else readers++;
    return result;
   }
   const owner=freeze({
    tryRead(){if(stopped||writing||readers>=4096)return null;return lease(false);},
    async tryInvoke(callback){
     if(typeof callback!=='function')throw new TypeError('callback');
     if(stopped||writing||readers!==0)return false;
     const l=lease(true);
     // No early-close authority is exposed to an asynchronous callback.
     const view=freeze({read:l.read,write:l.write});
     try{await callback(view);return true;}finally{l.close();}
    },
    stop(){if(stopped)return false;stopped=true;drain();return true;},
    state(){return retired?'retired':quarantined?'quarantined':stopped?'draining':'open';}
   });
   token=bank.reserve(request);
   return token===null?null:owner;
  },
  snapshot(){return bank.snapshot();},
  backingBytes(){return bank.backingBytes();}
 });
}
