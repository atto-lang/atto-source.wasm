// Trusted host accounting only. A reclaim acknowledgement is NOT proof of free.
// Capture trusted initialization intrinsics; no hostile-realm sandbox claim.
const MAX=(1n<<64n)-1n;
const MAX_NAMESPACE=(1n<<24n)-1n;
const SEQUENCE_LIMIT=(1n<<40n)-1n;
// Module-realm namespace allocator; never wraps or recycles ledger identities.
let nextLedgerNamespace=1n;
function mintLedgerNamespace(){if(nextLedgerNamespace===0n||nextLedgerNamespace>MAX_NAMESPACE)return 0n;return nextLedgerNamespace++;}
const NativeArray=Array,nativeDefine=Object.defineProperty,nativeFreeze=Object.freeze;
const nativeCreate=Object.create,nativeSafeInteger=Number.isSafeInteger,NativeRangeError=RangeError;
export function createPhysicalReservationLedger(cap,capacity=2){
 if(typeof cap!=='bigint'||cap<0n||cap>MAX||!nativeSafeInteger(capacity)||capacity<1||capacity>65536)throw new NativeRangeError('ledger configuration');
 const ticketNamespace=mintLedgerNamespace();
 let nextTicketSequence=1n;
 const slots=new NativeArray(capacity);
 for(let i=0;i<capacity;i++){
  nativeDefine(slots,i,{__proto__:null,value:{__proto__:null,generation:1n,charge:0n,receipt:null,ticket:0n}});
 }
 let used=0n;
 return nativeFreeze({
  get used(){return used;},
  reserve(bytes){
   if(typeof bytes!=='bigint'||bytes<=0n||bytes>MAX)throw new NativeRangeError('invalid charge');
   if(bytes>cap-used)return null;
   for(let i=0;i<capacity;i++){
    const entry=slots[i];
    if(entry.receipt!==null||entry.ticket!==0n||entry.generation===MAX)continue;
    const receipt=nativeFreeze(nativeCreate(null));
    entry.receipt=receipt;entry.charge=bytes;used+=bytes;return receipt;
   }
   return null;
  },
  acknowledgeReclaim(receipt){
   if(receipt===null||typeof receipt!=='object')return false;
   for(let i=0;i<capacity;i++){
    const entry=slots[i];
    if(entry.receipt!==receipt)continue;
    used-=entry.charge;entry.charge=0n;entry.receipt=null;entry.generation++;return true;
   }
   return false;
  },
  // Scalar receipt path. Tokens are globally unique within this module realm.
  reserveToken(bytes){
   if(typeof bytes!=='bigint'||bytes<=0n||bytes>MAX)throw new NativeRangeError('invalid charge');
   if(bytes>cap-used)return 0n;
   for(let i=0;i<capacity;i++){
    const entry=slots[i];
    if(entry.receipt!==null||entry.ticket!==0n||entry.generation===MAX)continue;
    if(ticketNamespace===0n||nextTicketSequence===0n||nextTicketSequence>=SEQUENCE_LIMIT)return 0n;
    const ticket=(ticketNamespace<<40n)|nextTicketSequence++;
    entry.ticket=ticket;entry.charge=bytes;used+=bytes;return ticket;
   }
   return 0n;
  },
  acknowledgeReclaimToken(ticket){
   if(typeof ticket!=='bigint'||ticket===0n||ticket===MAX)return false;
   for(let i=0;i<capacity;i++){
    const entry=slots[i];
    if(entry.ticket!==ticket)continue;
    used-=entry.charge;entry.charge=0n;entry.ticket=0n;entry.generation++;return true;
   }
   return false;
  }
 });
}
