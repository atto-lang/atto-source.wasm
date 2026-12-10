// Host DATA codec only. Does not confer actor or CONTROL authority.
const header = [65,84,65,68,1,1];
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true,ignoreBOM:true});
function deny() { throw new RangeError('invalid ADT DATA wire'); }
export function encode(value) {
  let payload, tag;
  switch(value?.kind) {
    case 'none': tag=0; payload=new Uint8Array(0); break;
    case 'ok': {
      const n=value.value;
      if(typeof n!=='bigint'||n<-(1n<<63n)||n>(1n<<63n)-1n)deny();
      tag=1; payload=new Uint8Array(8); new DataView(payload.buffer).setBigInt64(0,n,true); break;
    }
    case 'err': {
      const s=value.value;
      if(typeof s!=='string'||s.length>256)deny();
      // TextEncoder replaces unpaired UTF-16, so reject before encoding.
      for(let i=0;i<s.length;i++){
        const c=s.charCodeAt(i);
        if(c>=0xd800&&c<=0xdbff){
          const low=s.charCodeAt(++i);
          if(!(low>=0xdc00&&low<=0xdfff))deny();
        } else if(c>=0xdc00&&c<=0xdfff)deny();
      }
      const bytes=encoder.encode(s);
      if(bytes.length>256)deny();
      tag=2; payload=new Uint8Array(2+bytes.length);
      new DataView(payload.buffer).setUint16(0,bytes.length,true); payload.set(bytes,2); break;
    }
    default: deny();
  }
  const out=new Uint8Array(7+payload.length); out.set(header); out[6]=tag; out.set(payload,7); return out;
}
// Read typed-array internal slots, not shadowable properties or iterators.
// This is a trusted JS realm, not a defense against modified intrinsics.
const typedArrayProto=Object.getPrototypeOf(Uint8Array.prototype);
const viewTag=Object.getOwnPropertyDescriptor(typedArrayProto,Symbol.toStringTag).get;
const viewLength=Object.getOwnPropertyDescriptor(typedArrayProto,'length').get;
const viewBuffer=Object.getOwnPropertyDescriptor(typedArrayProto,'buffer').get;
const bufferLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
export function snapshotWire(input) {
  try {
    if(viewTag.call(input)!=='Uint8Array')deny();
    const n=viewLength.call(input);
    if(n<7||n>265)deny();
    bufferLength.call(viewBuffer.call(input)); // rejects shared storage
    // TypedArray constructor uses internal slots, not Symbol.iterator.
    const wire=new Uint8Array(input);
    if(wire.length!==n)deny();
    return wire;
  } catch { deny(); }
}
export function decode(input) {
  const wire=snapshotWire(input);
  if(!header.every((b,i)=>wire[i]===b))deny();
  const view=new DataView(wire.buffer);
  switch(wire[6]){
    case 0: if(wire.length!==7)deny(); return {kind:'none'};
    case 1: if(wire.length!==15)deny(); return {kind:'ok',value:view.getBigInt64(7,true)};
    case 2: {
      if(wire.length<9)deny();
      const n=view.getUint16(7,true);
      if(n>256||wire.length!==9+n)deny();
      let value; try{value=decoder.decode(wire.subarray(9));}catch{deny();}
      return {kind:'err',value};
    }
    default: deny();
  }
}
