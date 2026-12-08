import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSqlitePort,sqliteMutationImport,Status as S} from '../runtime/sqlite-mutation-port-v1.node.mjs';
const tmp=mkdtempSync(join(tmpdir(),'atto-sqlite-port-'));
const owner={tenant:1n,actor:2n,incarnation:1n,issuer:3n},cap={},digest=new Uint8Array(32);
const opts=(path,o=owner)=>({path,owner:o,capability:cap,maxOperations:2,maxBytes:2});
let checks=0;
const eq=(a,b)=>{checks++;assert.deepEqual(a,b);};
const want=(status,version=0n,sequence=0n)=>({status,version,sequence});
const put=(p,id,e,b)=>p.put(cap,id,digest,'k',BigInt(e),Uint8Array.of(b));
try{
 checks++;assert.throws(()=>openSqlitePort(opts(':memory:')),/durable WAL required/);
 for(let code=0;code<256;code++){
  const p=openSqlitePort(opts(join(tmp,'trace-'+code+'.db')));
  try{
   let c=code,v=0n;const receipts=new Map();
   for(let d=0;d<4;d++,c=Math.floor(c/4)){
    const a=c%4,id=a<2?'a':a===2?'b':'c',e=BigInt(a<2?0:a===2?1:2),b=a===1?9:1;
    const old=receipts.get(id);let expected;
    if(old)expected=old.e===e&&old.b===b?want(S.REPLAY,e+1n,old.seq):want(S.COLLISION);
    else if(e!==v)expected=want(S.CONFLICT,v);
    else if(receipts.size>=2)expected=want(S.PRESSURE);
    else{v++;receipts.set(id,{e,b,seq:v});expected=want(S.OK,v,v);}
    eq(put(p,id,e,b),expected);
   }
  }finally{p.close(cap);}
 }
 const path=join(tmp,'guest.db'),p=openSqlitePort(opts(path));
 try{
  eq(p.put({},'a',digest,'k',0n,Uint8Array.of(1)),want(S.DENIED));
  // Hand-encoded Wasm fixture: imports a 9-parameter function and private memory,
  // reexports the function. This is not compiler-generated Atto code.
  const enc=new TextEncoder(), str=s=>[enc.encode(s).length,...enc.encode(s)];
  const section=(id,b)=>[id,b.length,...b];
  const wasm=Uint8Array.from([0,97,115,109,1,0,0,0,
    ...section(1,[1,0x60,9,0x7f,0x7f,0x7f,0x7f,0x7f,0x7e,0x7f,0x7f,0x7f,1,0x7f]),
    ...section(2,[2,...str('host'),...str('put'),0,0,...str('host'),...str('memory'),2,0,1]),
    ...section(3,[1,0]),...section(7,[1,...str('run'),0,1]),
    ...section(10,[1,22,0,0x20,0,0x20,1,0x20,2,0x20,3,0x20,4,0x20,5,0x20,6,0x20,7,0x20,8,0x10,0,0x0b])]);
  const mem=new WebAssembly.Memory({initial:1,maximum:2});
  const b=new Uint8Array(mem.buffer);b[0]=97;b[40]=107;b[50]=1;
  const host=sqliteMutationImport(p,cap,mem);
  const {run}=new WebAssembly.Instance(new WebAssembly.Module(wasm),{host:{put:host,memory:mem}}).exports;
  const args=[0,1,4,40,1,0n,50,1,64];
  eq(run(...args.slice(0,8),65530),S.INVALID);
  eq(run(-1,...args.slice(1)),S.INVALID);
  eq(run(0,4097,...args.slice(2)),S.INVALID);
  eq(run(...args.slice(0,7),1048577,64),S.INVALID);
  checks++;assert.throws(()=>sqliteMutationImport(p,cap,new WebAssembly.Memory({initial:1,maximum:1,shared:true})),/private memory required/);
  b[0]=255;eq(run(...args),S.INVALID);b[0]=97;
  eq(run(...args),S.OK);const view=new DataView(mem.buffer,64,24);eq(view.getBigInt64(8,true),1n);eq(view.getBigInt64(16,true),1n);
  eq(run(...args),S.REPLAY);
  b[50]=9;eq(run(...args),S.COLLISION);b[50]=1;
  const next=openSqlitePort(opts(path,{...owner,incarnation:2n,issuer:4n}));
  try{eq(run(...args),S.FENCED);eq(put(next,'a',0,1),want(S.REPLAY,1n,1n));}
  finally{next.close(cap);}
  eq(p.close({}),false);eq(p.close(cap),true);eq(run(...args),S.DENIED);
 }finally{p.close(cap);}
 console.log('PASS Node SQLite port and real Wasm import fixture: 256 traces, 1024 transitions, '+checks+' assertions');
}finally{rmSync(tmp,{recursive:true,force:true});}
