import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {openSqlitePort,Status as S} from '../runtime/sqlite-mutation-port-v1.node.mjs';
const tmp=mkdtempSync(join(tmpdir(),'atto-sqlite-fault-')),cap={},digest=new Uint8Array(32);
const owner={tenant:1n,actor:2n,incarnation:1n,issuer:3n};
const config=(path,o=owner,n=2,b=8)=>({path,owner:o,capability:cap,maxOperations:n,maxBytes:b});
let checks=0;
const eq=(a,b)=>{checks++;assert.deepEqual(a,b);};
const put=(p,id,e,b)=>p.put(cap,id,digest,'k',BigInt(e),Uint8Array.from(b));
const count=(path)=>{const db=new DatabaseSync(path);try{return [db.prepare('SELECT count(*) n FROM receipts').get().n,db.prepare('SELECT count(*) n FROM records').get().n];}finally{db.close();}};
const sql=(path,s)=>{const db=new DatabaseSync(path);try{db.exec(s);}finally{db.close();}};
try{
 const path=join(tmp,'rollback.db'),p=openSqlitePort(config(path));
 try{
  sql(path,"CREATE TRIGGER reject_receipt BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'injected'); END;");
  eq(put(p,'a',0,[1]).status,S.UNKNOWN);eq(count(path),[0,0]);
  sql(path,'DROP TRIGGER reject_receipt;');
  eq(put(p,'a',0,[1]),{status:S.OK,version:1n,sequence:1n});
  eq(count(path),[1,1]);
 }finally{p.close(cap);}
 const countPath=join(tmp,'count.db'),c=openSqlitePort(config(countPath,owner,1,8));
 try{eq(put(c,'a',0,[]).status,S.OK);eq(put(c,'b',1,[]).status,S.PRESSURE);eq(put(c,'a',0,[]).status,S.REPLAY);}finally{c.close(cap);}
 const bytePath=join(tmp,'byte.db'),b=openSqlitePort(config(bytePath,owner,4,1));
 try{eq(put(b,'a',0,[1]).status,S.OK);eq(put(b,'b',1,[2]).status,S.PRESSURE);eq(put(b,'b',1,[]).status,S.OK);}finally{b.close(cap);}
 const crash=join(tmp,'crash.db'),url=new URL('../runtime/sqlite-mutation-port-v1.node.mjs',import.meta.url).href;
 const child=spawnSync(process.execPath,['--input-type=module','-e',`
   import {openSqlitePort} from ${JSON.stringify(url)};
   const cap={},p=openSqlitePort({path:process.argv[1],owner:{tenant:1n,actor:2n,incarnation:1n,issuer:3n},capability:cap,maxOperations:2,maxBytes:8});
   const r=p.put(cap,'op',new Uint8Array(32),'k',0n,Uint8Array.of(1));
   if(r.status!==0||r.sequence!==1n)process.exit(21);
   process.kill(process.pid,'SIGKILL');
 `,crash],{encoding:'utf8',timeout:15000});
 eq(child.signal,'SIGKILL');eq(count(crash),[1,1]);
 const next=openSqlitePort(config(crash,{...owner,incarnation:2n,issuer:4n}));
 try{
  eq(put(next,'op',0,[1]),{status:S.REPLAY,version:1n,sequence:1n});
  eq(put(next,'op',0,[2]).status,S.COLLISION);
 }finally{next.close(cap);}
 checks++;assert.throws(()=>openSqlitePort(config(crash,{...owner,incarnation:3n,issuer:5n},3,8)),/budget configuration mismatch/);
 checks++;assert.throws(()=>openSqlitePort(config(crash,{...owner,tenant:8n,incarnation:3n,issuer:5n})),/ownership claim denied/);
 eq(count(crash),[1,1]);
 console.log('PASS actual Node SQLite injected rollback, separate budgets and SIGKILL recovery: '+checks+' assertions');
}finally{rmSync(tmp,{recursive:true,force:true});}
