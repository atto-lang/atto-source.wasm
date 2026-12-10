// Trusted compiler artifact adapter; NOT arbitrary Wasm sandbox admission.
// Local descriptor agreement is not authenticated actor authority.
const byteLength=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'byteLength').get;
const text=new TextDecoder('utf-8',{fatal:true});
export function instantiateNominalLocal(module,expectedWireType){
 if(!(module instanceof WebAssembly.Module)||typeof expectedWireType!=='string'||expectedWireType.length>320||!expectedWireType.startsWith('atto.enum.local.v1:'))throw new Error('E_NOMINAL_MODULE');
 const sections=WebAssembly.Module.customSections(module,'atto.enum.local.dispatch.v1');
 if(sections.length!==1||sections[0].byteLength>320||text.decode(sections[0])!==expectedWireType||WebAssembly.Module.imports(module).length!==0)throw new Error('E_NOMINAL_MODULE');
 const exports=WebAssembly.Module.exports(module);
 if(exports.length!==2||!exports.some(e=>e.name==='nominal_main'&&e.kind==='function')||!exports.some(e=>e.name==='nominal_receive'&&e.kind==='function'))throw new Error('E_NOMINAL_MODULE');
 const guest=new WebAssembly.Instance(module).exports;
 let ready=false;
 return Object.freeze({
  async on_message(){
   if(ready)throw new Error('E_MAIN_ALREADY_CALLED');
   const value=guest.nominal_main();ready=true;
   return {value:String(value),stdout:'',actors:1};
  },
  async on_route({actor_id,wire_type,buffer}){
   if(!ready)throw new Error('E_GUEST_NOT_READY');
   if(actor_id!==1)throw new Error('E_ACTOR_REF');
   if(wire_type!==expectedWireType)throw new Error('E_ROUTE_WIRE');
   let tag,len,payload;
   try{
    len=byteLength.call(buffer);
    if(len!==1&&len!==9)throw new Error('length');
    const view=new DataView(buffer);tag=view.getUint8(0);payload=len===9?view.getBigInt64(1,true):0n;
   }catch{throw new Error('E_ROUTE_WIRE');}
   let output;
   try{output=guest.nominal_receive(tag,len,payload);}catch(error){if(error instanceof WebAssembly.RuntimeError)throw new Error('E_ROUTE_WIRE');throw error;}
   return {value:'delivered',stdout:String(output)+'\n',actors:1};
  }
 });
}
