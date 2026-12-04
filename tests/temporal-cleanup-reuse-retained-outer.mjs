import {TemporalControlRef32Table} from '../src/temporal-control-ref32-v1.mjs';
// Trusted host lexical lifetime test, not compiled guest or parallel Worker evidence.
function reuseDuringOuterLoan(Heap){
 const require=(x,m)=>{if(!x)throw Error(m)};
 let histories=0,revocations=0,reuses=0,exhaustions=0;
 const denies=(f,re)=>{try{f()}catch(e){require(re.test(e.message),"unexpected "+e.message);return}throw Error("unexpected success")};
 for(let limit=1;limit<=8;limit++)for(let mode of ["read","write"])for(let fault of [false,true])for(let destroyOuter of [false,true]){
  const h=new Heap(2,8,2,limit),outer=h.allocate(4);let inner=h.allocate(4);const seen=new Set(),views=[],marker=Error("inner fault");
  h.with_loan(outer,"write",x=>{
    x.write(0,77);
    for(let g=1;g<=limit;g++){
      require(!seen.has(inner.word),"reissued numeric word");seen.add(inner.word);
      const run=()=>h.with_loan(inner,mode,y=>{views.push(y);if(mode==="write")y.write(0,g);else require(y.read(0)===0,"new bytes");h.destroy(inner);require(h.stats().loans===2&&h.stats().bytes===8,"premature refund");if(fault)throw marker;});
      if(fault){let caught=false;try{run()}catch(e){require(e===marker,"fault identity");caught=true}require(caught,"missing fault");}else run();
      require(h.stats().loans===1&&h.stats().bytes===4&&x.read(0)===77,"outer retention");
      denies(()=>views.at(-1).read(0),/E_TEMPORAL_AUTHORITY/);revocations++;
      const old=inner;
      if(g<limit){inner=h.allocate(4);require(inner.word!==old.word,"stale word");denies(()=>h.acquire(old,"read"),/E_CONTROL_REF32_AUTHORITY/);reuses++;}
      else{denies(()=>h.allocate(4),/E_CONTROL_REF32_FULL/);exhaustions++;}
    }
    for(const v of views){denies(()=>v.write(0,1),/E_TEMPORAL_AUTHORITY/);revocations++;}
    if(destroyOuter){h.destroy(outer);require(h.stats().bytes===4&&x.read(0)===77,"outer destroy pin");}
  });
  require(h.stats().loans===0&&h.stats().bytes===(destroyOuter?0:4),"final ledger");h.stop();
  require(h.stats().phase==="retired"&&h.stats().bytes===0,"terminal");histories++;
 }
 return {histories,reuses,revocations,exhaustions};
}
console.log(JSON.stringify(reuseDuringOuterLoan(TemporalControlRef32Table)));
