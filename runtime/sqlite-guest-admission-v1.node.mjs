// Trusted dispatcher-only admission profile. Not a general Wasm sandbox.
// Denied modules cannot open/claim a database, even through a start function.
import {openSqlitePort,sqliteMutationImport,Status} from './sqlite-mutation-port-v1.node.mjs';
const MAX_MODULE=1<<20;
export const SQLITE_IMPORT_PROFILE=Object.freeze({module:'host',operation:'put',memory:'memory',maxPages:2});
function reject(message){throw new Error('SQLITE_ADMISSION: '+message);}
function noStart(bytes){
  // Module has already passed engine validation. Walk section lengths to reject
  // start without confusing bytes inside data/custom sections with section IDs.
  let pos=8;
  while(pos<bytes.length){
    const id=bytes[pos++];let size=0,scale=1,terminated=false;
    for(let i=0;i<5;i++){
      if(pos>=bytes.length)reject('truncated length');
      const b=bytes[pos++];size+=(b&127)*scale;
      if(!(b&128)){terminated=true;break;}scale*=128;
    }
    if(!terminated||size>bytes.length-pos)reject('invalid section length');
    if(id===8)reject('start section forbidden');
    pos+=size;
  }
}
// A Wasm-exported function has an exact engine-checked type, unlike a plain
// JS function (which can adapt to an arbitrary imported signature).
const TYPED_PUT=new WebAssembly.Module(Uint8Array.of(
  0,97,115,109,1,0,0,0,
  1,14,1,0x60,9,0x7f,0x7f,0x7f,0x7f,0x7f,0x7e,0x7f,0x7f,0x7f,1,0x7f,
  2,12,1,4,104,111,115,116,3,112,117,116,0,0,
  7,7,1,3,112,117,116,0,0
));
export function admitSqliteGuest(bytes,grant,expectedGrant,config){
  // Only a trusted dispatcher may call this function or retain its result.
  // The grant and config come from host policy, never from guest imports.
  if(!expectedGrant||typeof expectedGrant!=='object'||grant!==expectedGrant)reject('capability denied');
  if(!(bytes instanceof Uint8Array)||bytes.buffer instanceof SharedArrayBuffer||
      bytes.length<8||bytes.length>MAX_MODULE)reject('module budget');
  const owned=Uint8Array.from(bytes);
  const module=new WebAssembly.Module(owned);
  noStart(owned);
  const imports=WebAssembly.Module.imports(module);
  const expected=new Set(['host:put:function','host:memory:memory']);
  if(imports.length!==expected.size||imports.some(i=>!expected.delete(i.module+':'+i.name+':'+i.kind))||expected.size)
    reject('import profile mismatch');
  const memory=new WebAssembly.Memory({initial:1,maximum:SQLITE_IMPORT_PROFILE.maxPages});
  const capability=Object.freeze({});
  let invoke=null,port=null;
  // Engine link/initialization must succeed before opening any database.
  const typed=new WebAssembly.Instance(TYPED_PUT,{host:{put:(...args)=>invoke?invoke(...args):Status.DENIED}}).exports.put;
  const instance=new WebAssembly.Instance(module,{host:{memory,put:typed}});
  port=openSqlitePort({...config,capability});
  invoke=sqliteMutationImport(port,capability,memory);
  return Object.freeze({
    instance,memory,
    revoke(){
      invoke=null;
      if(port){port.close(capability);port=null;}
    }
  });
}
