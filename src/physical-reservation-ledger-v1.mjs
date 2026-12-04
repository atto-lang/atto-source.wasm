// Trusted host accounting only. A reclaim acknowledgement is NOT proof of free.
const MAX=(1n<<64n)-1n;
export function createPhysicalReservationLedger(cap,capacity=2){
 if(typeof cap!=='bigint'||cap<0n||cap>MAX||!Number.isSafeInteger(capacity)||capacity<1||capacity>65536)throw RangeError('ledger configuration');
 const slots=Array.from({length:capacity},()=>({generation:1n,charge:0n,receipt:null}));
 let used=0n;
 return Object.freeze({
  get used(){return used;},
  reserve(bytes){
   if(typeof bytes!=='bigint'||bytes<=0n||bytes>MAX)throw RangeError('invalid charge');
   if(bytes>cap-used)return null;
   const entry=slots.find(e=>e.receipt===null&&e.generation!==MAX);
   if(!entry)return null;
   const receipt=Object.freeze(Object.create(null));
   entry.receipt=receipt;entry.charge=bytes;used+=bytes;return receipt;
  },
  acknowledgeReclaim(receipt){
   if(receipt===null||typeof receipt!=='object')return false;
   const entry=slots.find(e=>e.receipt===receipt);
   if(!entry)return false;
   used-=entry.charge;entry.charge=0n;entry.receipt=null;entry.generation++;return true;
  }
 });
}
