// Differential execution across independent actual SQLite implementations.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,existsSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openSqlitePort} from '../runtime/sqlite-mutation-port-v1.node.mjs';
const native=resolve(process.argv[2],'native'),tmp=mkdtempSync(join(tmpdir(),'atto-sqlite-diff-'));
function run(command,args){
 const p=spawnSync(command,args,{encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024});
 assert.equal(p.status,0,p.error?.message??p.stderr);
 return p.stdout;
}
const actions=[['a','k',0n,[1],0],['a','k',0n,[2],0],['b','k',1n,[1,2],0],
 ['c','z',0n,[],0],['a','k',0n,[1],1],['d','k',2n,[3],0]];
try{
 const lib=join(tmp,'libgate.so');
 run('cc',['-std=c11','-Wall','-Wextra','-Werror','-O2','-fPIC','-shared','-I'+native,
  join(native,'sqlite_local_store.c'),join(native,'sqlite_owned_gate.c'),'-lsqlite3','-o',lib]);
 const oracle=JSON.parse(run('python3',[fileURLToPath(new URL('./sqlite-native-differential.py',import.meta.url)),lib]));
 const owner={tenant:1n,actor:2n,incarnation:1n,issuer:3n},cap={};
 let traceIndex=0,checks=0;
 const path=join(tmp,'node.db');
 for(const [maxOperations,maxBytes] of [[2,4],[4,2]]){
  for(let code=0;code<6**4;code++){
   const p=openSqlitePort({path,owner,capability:cap,maxOperations,maxBytes});
   try{
    let c=code;
    for(let depth=0;depth<4;depth++){
     const divisor=6**(3-depth),idx=Math.floor(c/divisor);c%=divisor;
     const [id,key,v,b,d]=actions[idx];const digest=new Uint8Array(32);digest[0]=d;
     const r=p.put(cap,id,digest,key,v,Uint8Array.from(b));
     assert.deepEqual([r.status,String(r.version),String(r.sequence)],oracle[traceIndex][depth],
       'trace '+traceIndex+' depth '+depth);
     checks++;
    }
   }finally{
    p.close(cap);
    for(const s of ['','-wal','-shm'])if(existsSync(path+s))unlinkSync(path+s);
   }
   traceIndex++;
  }
 }
 assert.equal(traceIndex,oracle.length);
 console.log('PASS native C / Node actual SQLite differential: '+traceIndex+' traces, '+checks+' transitions, '+checks*3+' compared fields');
}finally{rmSync(tmp,{recursive:true,force:true});}
