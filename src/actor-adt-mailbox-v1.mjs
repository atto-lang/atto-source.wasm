// Serialized trusted-host DATA copy mailbox. No guest/runtime authority.
import {decode,snapshotWire} from './actor-adt-data-wire-v1.mjs';
const maxTicket=(1n<<64n)-1n;
export class Mailbox {
  #pending=new Map(); #queued=[]; #bytes=0; #closed=false; #serial=0n;
  #slots; #capacity;
  constructor(slots,capacity){
    if(!Number.isSafeInteger(slots)||slots<1||slots>4096||
       !Number.isSafeInteger(capacity)||capacity<7||capacity>4096*265)throw new RangeError('bounds');
    this.#slots=slots;this.#capacity=capacity;
  }
  stats(){return {reserved:this.#pending.size,queued:this.#queued.length,bytes:this.#bytes,closed:this.#closed};}
  reserve(frame){
    if(this.#closed)throw new Error('closed');
    const snapshot=snapshotWire(frame);
    const value=decode(snapshot);
    if(this.#pending.size+this.#queued.length>=this.#slots||snapshot.length>this.#capacity-this.#bytes)throw new Error('full');
    if(this.#serial===maxTicket)throw new Error('exhausted');
    const ticket=Object.freeze({});
    this.#pending.set(ticket,{length:snapshot.length,value});
    this.#serial++;this.#bytes+=snapshot.length;return ticket;
  }
  #entry(ticket){
    const entry=this.#pending.get(ticket);if(!entry)throw new Error('ticket');return entry;
  }
  commit(ticket){
    if(this.#closed)throw new Error('closed');
    const entry=this.#entry(ticket);
    this.#queued.push(entry);this.#pending.delete(ticket);
  }
  rollback(ticket){
    const entry=this.#entry(ticket);this.#pending.delete(ticket);this.#bytes-=entry.length;
  }
  // Dequeue is not handler completion, durable settlement or application ACK.
  poll(){
    const entry=this.#queued[0];
    if(!entry)return {kind:this.#closed?'closed_drained':'open_empty'};
    const result={kind:'message',value:entry.value};
    this.#queued.shift();this.#bytes-=entry.length;return result;
  }
  receive(){
    const entry=this.#queued.shift();if(!entry)return undefined;
    this.#bytes-=entry.length;return entry.value;
  }
  // Graceful close retains committed DATA. Forced abort discards it.
  // The count is not a per-message settlement receipt.
  abort(){
    this.close();
    const discarded=this.#queued.length;
    this.#queued.length=0;this.#bytes=0;
    return discarded;
  }
  close(){
    this.#closed=true;for(const entry of this.#pending.values())this.#bytes-=entry.length;this.#pending.clear();
  }
}
