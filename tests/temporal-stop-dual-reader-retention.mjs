import {TemporalControlRef32Table,make_promotion_source,promotion_source_bytes} from '../src/temporal-control-ref32-v1.mjs';
// Actual host retention; not Wasm guest or parallel-agent evidence.
function checkStopRetention(Heap,makeSource,sourceBytes){
 const check=(b,m)=>{if(!b)throw Error(m)};
 let histories=0,releaseChecks=0,denials=0,refunds=0;
 const denied=(f,re)=>{try{f()}catch(e){check(re.test(e.message),e.message);denials++;return}throw Error("accepted forbidden op")};
 const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
 for(let cap=1;cap<=8;cap++)for(const order of orders)for(let destroy of [false,true])for(let mode of ["read","write"]){
   const h=new Heap(2,8,3,cap),source=makeSource(new Uint8Array([17,18,19,20])),a=h.promote_bytes(source),b=h.allocate(4);
   denied(()=>sourceBytes(source),/E_TEMPORAL_SOURCE/);
   const w=h.acquire(b,"write");h.write(w,0,99);h.release(w);
   const leases=[h.acquire(a,"read"),h.acquire(a,"read"),h.acquire(b,mode)];
   if(destroy)h.destroy(a);
   h.stop();h.stop();
   denied(()=>h.acquire(b,"read"),/E_TEMPORAL_CLOSED/);
   denied(()=>h.allocate(1),/E_TEMPORAL_CLOSED/);
   const retry=makeSource(new Uint8Array([5]));denied(()=>h.promote_bytes(retry),/E_TEMPORAL_CLOSED/);check(sourceBytes(retry)[0]===5,"failed promotion consumed source");
   const alive=[true,true,true];
   const verify=()=>{const aLive=alive[0]||alive[1],bLive=alive[2],slots=Number(aLive)+Number(bLive),s=h.stats();check(s.phase===(slots?"draining":"retired")&&s.slots===slots&&s.draining===slots&&s.bytes===4*slots&&s.loans===alive.filter(Boolean).length,"ledger");
     for(let j=0;j<3;j++)if(alive[j])check(h.read(leases[j],0)===(j===2?99:17),"retained payload");};
   verify();
   for(const j of order){const before=h.stats().bytes;h.release(leases[j]);alive[j]=false;verify();refunds+=before-h.stats().bytes;denied(()=>h.release(leases[j]),/E_TEMPORAL_AUTHORITY/);denied(()=>h.read(leases[j],0),/E_TEMPORAL_AUTHORITY/);releaseChecks++;}
   histories++;
 }
 return {histories,releaseChecks,denials,refundedBytes:refunds};
}
console.log(JSON.stringify(checkStopRetention(TemporalControlRef32Table,make_promotion_source,promotion_source_bytes)));
