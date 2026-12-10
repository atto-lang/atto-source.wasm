// Serialized trusted-host DATA copy mailbox. No guest/runtime authority.
import {decode} from './actor-adt-data-wire-v1.mjs';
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
    // Restrict this trusted host API to ordinary byte views, not user proxies or subclass hooks.
    if(!(frame instanceof Uint8Array)||Object.getPrototypeOf(frame)!==Uint8Array.prototype||
       !(frame.buffer instanceof ArrayBuffer)||frame.length<7||frame.length>265)throw new RangeError('frame');
    const snapshot=new Uint8Array(frame);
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
  receive(){
    const entry=this.#queued.shift();if(!entry)return undefined;
    this.#bytes-=entry.length;return entry.value;
  }
  close(){
    this.#closed=true;for(const entry of this.#pending.values())this.#bytes-=entry.length;this.#pending.clear();
  }
}
