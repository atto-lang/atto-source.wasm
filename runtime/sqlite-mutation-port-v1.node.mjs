// Trusted Node-only SQLite mutation reference. No guest path, SQL, owner or key authority.
import {DatabaseSync} from 'node:sqlite';
const maxText=4096, maxPayload=1<<20, maxI64=(1n<<63n)-1n;
const validId=x=>typeof x==='bigint'&&x>0n&&x<=maxI64;
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const encoder=new TextEncoder();
const text=x=>typeof x==='string'&&x.length>0&&x.length<=maxText&&!x.includes('\0')&&encoder.encode(x).length<=maxText&&decoder.decode(encoder.encode(x))===x;
const bytes=(x,n)=>x instanceof Uint8Array&&x.length<=n&&!(x.buffer instanceof SharedArrayBuffer);
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
export const Status=Object.freeze({OK:0,REPLAY:1,CONFLICT:2,COLLISION:3,DENIED:4,INVALID:7,ERROR:8,PRESSURE:9,FENCED:10,UNKNOWN:11});
const result=(status,version=0n,sequence=0n)=>Object.freeze({status,version,sequence});
export function openSqlitePort({path,owner,capability,maxOperations,maxBytes}) {
  // No capability is inferred from guest code. Object identity is private to dispatcher.
  if(typeof capability!=='object'||capability===null||!text(path)||!owner||
    ![owner.tenant,owner.actor,owner.incarnation,owner.issuer].every(validId)||
    !Number.isSafeInteger(maxOperations)||maxOperations<1||maxOperations>65536||
    !Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>64*maxPayload)
    throw new TypeError('invalid trusted configuration');
  const o=Object.freeze({...owner});
  const db=new DatabaseSync(path); let closed=false;
  function query(sql,...args){const s=db.prepare(sql);s.setReadBigInts(true);return s.get(...args);}
  function run(sql,...args){return db.prepare(sql).run(...args);}
  function transaction(f){
    db.exec('BEGIN IMMEDIATE');
    let committing=false;
    try{const out=f();committing=true;db.exec('COMMIT');return out;}
    catch(e){try{db.exec('ROLLBACK');}catch{throw new Error('unknown transaction outcome');}
      if(committing)throw new Error('unknown commit outcome');throw e;}
  }
  function fence(){
    const row=query('SELECT * FROM fence WHERE slot=1');
    return row&&row.tenant===o.tenant&&row.actor===o.actor&&row.incarnation===o.incarnation&&row.issuer===o.issuer;
  }
  try{
    db.exec('PRAGMA busy_timeout=5000');
    if(query('PRAGMA journal_mode=WAL').journal_mode!=='wal')throw new Error('durable WAL required');
    db.exec('PRAGMA synchronous=FULL');
    if(query('PRAGMA synchronous').synchronous!==2n)throw new Error('FULL synchronization required');
    transaction(()=>{
      db.exec('CREATE TABLE IF NOT EXISTS fence(slot INTEGER PRIMARY KEY CHECK(slot=1),tenant INTEGER NOT NULL,actor INTEGER NOT NULL,incarnation INTEGER NOT NULL,issuer INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS config(slot INTEGER PRIMARY KEY CHECK(slot=1),ops INTEGER NOT NULL,bytes INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS records(k TEXT PRIMARY KEY,v INTEGER NOT NULL,b BLOB NOT NULL);CREATE TABLE IF NOT EXISTS receipts(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,k TEXT NOT NULL,expected INTEGER NOT NULL,d BLOB NOT NULL,b BLOB NOT NULL)');
      run('INSERT OR IGNORE INTO config VALUES(1,?,?)',maxOperations,maxBytes);
      const limits=query('SELECT ops,bytes FROM config WHERE slot=1');
      if(limits.ops!==BigInt(maxOperations)||limits.bytes!==BigInt(maxBytes))throw new Error('budget configuration mismatch');
      const old=query('SELECT * FROM fence WHERE slot=1');
      if(old&&(old.tenant!==o.tenant||old.actor!==o.actor||old.incarnation>=o.incarnation))throw new Error('ownership claim denied');
      run('INSERT INTO fence VALUES(1,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET incarnation=excluded.incarnation,issuer=excluded.issuer',o.tenant,o.actor,o.incarnation,o.issuer);
    });
  }catch(e){db.close();throw e;}
  return Object.freeze({
    put(token,id,digest,key,expected,payload){
      if(token!==capability||closed)return result(Status.DENIED);
      if(!text(id)||!text(key)||!bytes(digest,32)||digest.length!==32||!bytes(payload,maxPayload)||
        typeof expected!=='bigint'||expected<0n||expected>=maxI64)return result(Status.INVALID);
      const d=Uint8Array.from(digest),b=Uint8Array.from(payload);
      try{return transaction(()=>{
        if(!fence())return result(Status.FENCED);
        const old=query('SELECT * FROM receipts WHERE id=?',id);
        if(old)return old.k===key&&old.expected===expected&&same(old.d,d)&&same(old.b,b)?
          result(Status.REPLAY,expected+1n,old.seq):result(Status.COLLISION);
        const cur=query('SELECT v FROM records WHERE k=?',key)?.v??0n;
        if(cur!==expected)return result(Status.CONFLICT,cur);
        const use=query('SELECT count(*) AS n,coalesce(sum(length(b)),0) AS b FROM receipts');
        if(use.n>=BigInt(maxOperations)||use.b+BigInt(b.length)>BigInt(maxBytes))return result(Status.PRESSURE);
        run('INSERT INTO records VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,b=excluded.b',key,expected+1n,b);
        run('INSERT INTO receipts(id,k,expected,d,b) VALUES(?,?,?,?,?)',id,key,expected,d,b);
        const seq=query('SELECT seq FROM receipts WHERE id=?',id).seq;
        return result(Status.OK,expected+1n,seq);
      });}catch{return result(Status.UNKNOWN);}
    },
    close(token){if(token!==capability)return false;if(!closed){db.close();closed=true;}return true;}
  });
}

// Narrow import ABI: fixed host-authorized port and memory; no shared memory.
// All ranges checked BEFORE any mutation. No borrowed bytes escape this call.
// output is 24 bytes: status i32, reserved i32, version i64, sequence i64 LE.
export function sqliteMutationImport(port,capability,memory) {
  if(!(memory instanceof WebAssembly.Memory)||memory.buffer instanceof SharedArrayBuffer)throw new TypeError('private memory required');
  return (ip,il,dp,kp,kl,expected,bp,bl,out)=>{
    const buf=memory.buffer;
    if(buf instanceof SharedArrayBuffer)return Status.INVALID;
    const range=(p,n,cap)=>Number.isInteger(p)&&Number.isInteger(n)&&p>=0&&n>=0&&n<=cap&&p<=buf.byteLength&&n<=buf.byteLength-p;
    if(!range(ip,il,maxText)||!range(dp,32,32)||!range(kp,kl,maxText)||!range(bp,bl,maxPayload)||!range(out,24,24))return Status.INVALID;
    let id,key;
    try{id=decoder.decode(new Uint8Array(buf,ip,il));key=decoder.decode(new Uint8Array(buf,kp,kl));}catch{return Status.INVALID;}
    const r=port.put(capability,id,new Uint8Array(buf,dp,32),key,expected,new Uint8Array(buf,bp,bl));
    const v=new DataView(buf,out,24);
    v.setInt32(0,r.status,true);v.setInt32(4,0,true);v.setBigInt64(8,r.version,true);v.setBigInt64(16,r.sequence,true);
    return r.status;
  };
}
