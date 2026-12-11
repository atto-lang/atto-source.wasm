// Local SQLite reference, not compiler output or distributed worker authentication.
import { DatabaseSync } from 'node:sqlite';
const B=1n<<31n, MAX=65536n, I64MAX=(1n<<63n)-1n;
const bounded=(v,min,max)=>typeof v==='bigint'&&v>=min&&v<=max;
export class DurableQ31 {
  #db; #beforeCommit;
  // Test-only fault injection; production callers must omit the callback.
  constructor(path,beforeCommit=()=>{}){
    this.#db=new DatabaseSync(path);this.#beforeCommit=beforeCommit;
    this.#db.exec(`PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS dataset(epoch INTEGER PRIMARY KEY CHECK(epoch>0), limit_n INTEGER NOT NULL CHECK(limit_n BETWEEN 1 AND 65536), count_n INTEGER NOT NULL DEFAULT 0 CHECK(count_n BETWEEN 0 AND limit_n), high INTEGER NOT NULL DEFAULT 0, low INTEGER NOT NULL DEFAULT 0 CHECK(low BETWEEN 0 AND 2147483647)) STRICT;
      CREATE TABLE IF NOT EXISTS input(epoch INTEGER NOT NULL REFERENCES dataset(epoch), idx INTEGER NOT NULL CHECK(idx BETWEEN 0 AND 65535), x INTEGER NOT NULL CHECK(x BETWEEN -2147483648 AND 2147483647), y INTEGER NOT NULL CHECK(y BETWEEN -2147483648 AND 2147483647), PRIMARY KEY(epoch,idx)) STRICT;
      CREATE TABLE IF NOT EXISTS accepted(epoch INTEGER NOT NULL REFERENCES dataset(epoch), start INTEGER NOT NULL CHECK(start>=0), n INTEGER NOT NULL CHECK(n BETWEEN 1 AND 65536), high INTEGER NOT NULL, low INTEGER NOT NULL CHECK(low BETWEEN 0 AND 2147483647), PRIMARY KEY(epoch,start)) STRICT;`);
  }
  #stmt(sql){const s=this.#db.prepare(sql);s.setReadBigInts(true);return s;}
  #current(){return this.#stmt('SELECT * FROM dataset ORDER BY epoch DESC LIMIT 1').get();}
  #transaction(op,fn){
    this.#db.exec('BEGIN IMMEDIATE');
    try {const ok=fn();if(!ok){this.#db.exec('ROLLBACK');return false;}
      this.#beforeCommit(op);this.#db.exec('COMMIT');return true;
    } catch(e){if(this.#db.isTransaction)this.#db.exec('ROLLBACK');throw e;}
  }
  install(epoch,inputs){
    if(!bounded(epoch,1n,I64MAX)||!Array.isArray(inputs)||!inputs.length||inputs.length>Number(MAX))return false;
    const copy=[];
    for(const pair of inputs){if(!Array.isArray(pair)||pair.length!==2||!pair.every(v=>bounded(v,-B,B-1n)))return false;copy.push([...pair]);}
    return this.#transaction('install',()=>{
      const d=this.#current();if(d&&(epoch<=d.epoch||d.count_n!==d.limit_n))return false;
      this.#stmt('INSERT INTO dataset(epoch,limit_n) VALUES(?,?)').run(epoch,BigInt(copy.length));
      const insert=this.#stmt('INSERT INTO input VALUES(?,?,?,?)');
      copy.forEach(([x,y],i)=>insert.run(epoch,BigInt(i),x,y));return true;
    });
  }
  add(epoch,start,n,high,low){
    if(!bounded(epoch,1n,I64MAX)||!bounded(start,0n,MAX-1n)||!bounded(n,1n,MAX)||!bounded(high,-MAX*B,MAX*B)||!bounded(low,0n,B-1n))return false;
    return this.#transaction('add',()=>{
      const d=this.#current();if(!d||epoch!==d.epoch||start+n>d.limit_n||d.count_n+n>d.limit_n)return false;
      if(this.#stmt('SELECT 1 FROM accepted WHERE epoch=? AND start<? AND start+n>? LIMIT 1').get(epoch,start+n,start))return false;
      const rows=this.#stmt('SELECT x,y FROM input WHERE epoch=? AND idx>=? AND idx<? ORDER BY idx').all(epoch,start,start+n);
      if(BigInt(rows.length)!==n)throw Error('incomplete trusted snapshot');
      const exact=rows.reduce((v,{x,y})=>v+x*y,0n);if(exact!==high*B+low)return false;
      const raw=d.low+low,carry=raw/B;
      this.#stmt('INSERT INTO accepted VALUES(?,?,?,?,?)').run(epoch,start,n,high,low);
      this.#stmt('UPDATE dataset SET count_n=?,high=?,low=? WHERE epoch=?').run(d.count_n+n,d.high+high+carry,raw%B,epoch);return true;
    });
  }
  snapshot(){
    this.#db.exec('BEGIN');
    try {const d=this.#current();if(!d){this.#db.exec('COMMIT');return null;}
      const intervals=this.#stmt('SELECT start,n,high,low FROM accepted WHERE epoch=? ORDER BY start').all(d.epoch);
      const q=(d.high*B+d.low)/B;
      const result={...d,intervals,finished:d.count_n===d.limit_n?(q< -B?-B:q>=B?B-1n:q):null};
      this.#db.exec('COMMIT');return result;
    }catch(e){if(this.#db.isTransaction)this.#db.exec('ROLLBACK');throw e;}
  }
  close(){this.#db.close();}
}
