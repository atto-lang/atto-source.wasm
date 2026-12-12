import assert from 'node:assert/strict';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {admitSqliteGuest} from '../runtime/sqlite-guest-admission-v1.node.mjs';
import {Status as S} from '../runtime/sqlite-mutation-port-v1.node.mjs';
const tmp=mkdtempSync(join(tmpdir(),'atto-sqlite-admission-')),grant={},path=join(tmp,'db.sqlite');
const config={path,owner:{tenant:1n,actor:2n,incarnation:1n,issuer:3n},maxOperations:2,maxBytes:8};
const enc=new TextEncoder(),str=s=>[enc.encode(s).length,...enc.encode(s)],sec=(id,b)=>[id,b.length,...b];
function fixture({name='put',start=false,min=1,expectedType=0x7e,resultType=0x7f}={}){
  return Uint8Array.from([0,97,115,109,1,0,0,0,
    ...sec(1,[2,0x60,9,0x7f,0x7f,0x7f,0x7f,0x7f,expectedType,0x7f,0x7f,0x7f,1,resultType,0x60,0,0]),
    ...sec(2,[2,...str('host'),...str(name),0,0,...str('host'),...str('memory'),2,0,min]),
    ...sec(3,[2,0,1]),...sec(7,[1,...str('run'),0,1]),
    ...(start?sec(8,[2]):[]),
    ...sec(10,[2,22,0,0x20,0,0x20,1,0x20,2,0x20,3,0x20,4,0x20,5,0x20,6,0x20,7,0x20,8,0x10,0,0x0b,2,0,0x0b])]);
}
let checks=0;
function eq(a,b){checks++;assert.deepEqual(a,b);}
function deny(bytes,provided,error){checks++;assert.throws(()=>admitSqliteGuest(bytes,provided,grant,config),error);eq(existsSync(path),false);}
try{
 deny(fixture(),{},/capability denied/);
 deny(fixture({name:'other'}),grant,/import profile mismatch/);
 deny(fixture({start:true}),grant,/start section forbidden/);
 deny(fixture({min:3}),grant,WebAssembly.LinkError);
 deny(fixture({expectedType:0x7f}),grant,WebAssembly.LinkError);
 deny(fixture({resultType:0x7e}),grant,WebAssembly.LinkError);
 deny(new Uint8Array((1<<20)+1),grant,/module budget/);
 const guest=admitSqliteGuest(fixture(),grant,grant,config);
 const run=guest.instance.exports.run,b=new Uint8Array(guest.memory.buffer),args=[0,1,4,40,1,0n,50,1,64];
 b[0]=97;b[40]=107;b[50]=1;
 eq(run(...args.slice(0,8),65530),S.INVALID);
 eq(run(...args),S.OK);eq(run(...args),S.REPLAY);
 guest.revoke();guest.revoke();
 b[0]=98;eq(run(...args.slice(0,5),1n,...args.slice(6)),S.DENIED);
 const db=new DatabaseSync(path);
 try{eq(db.prepare('SELECT count(*) n FROM receipts').get().n,1);eq(db.prepare('SELECT v FROM records').get().v,1);}finally{db.close();}
 console.log('PASS Wasm SQLite admission: '+checks+' assertions; denied link/start/grant create no database; revocation prevents effects');
}finally{rmSync(tmp,{recursive:true,force:true});}
