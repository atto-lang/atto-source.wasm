// Standalone, bounded Bool/Int SSA DAG -> WebAssembly binary reference.
// NOT a production Atto compiler backend. Run: node ssa_leaf_wasm_reference.mjs
import assert from 'node:assert/strict';
const B=(phis,defs,exit)=>({phis,defs,exit});
const D=(id,kind,op,value)=>({id,kind,op,value});
const P=(id,kind,incoming)=>({id,kind,incoming});
const V=[0n,1n,-1n,17n,-19n,-(1n<<63n),(1n<<63n)-1n,0x123456789abcdefn];
function corpus(){
  const out=[];
  for(const c of [0n,1n]){
    for(const a of V)for(const b of V)out.push({kind:'i64',expected:c?a:b,blocks:[
      B([],[D(40,'bool','const',c),D(2,'bool','copy',40)],['branch',2,1,2]),
      B([],[D(100,'i64','const',a)],['goto',3]),B([],[D(7,'i64','const',b)],['goto',3]),
      B([P(9,'i64',[[1,100],[2,7]])],[D(8,'i64','copy',9)],['return',8]) ]});
    for(const a of [0n,1n])for(const b of [0n,1n])out.push({kind:'bool',expected:c?a:b,blocks:[
      B([],[D(1,'bool','const',c)],['branch',1,1,2]),B([],[D(2,'bool','const',a)],['goto',3]),
      B([],[D(3,'bool','const',b)],['goto',3]),B([P(4,'bool',[[1,2],[2,3]])],[D(5,'bool','copy',4)],['return',5]) ]});
    for(const c2 of [0n,1n])out.push({kind:'i64',expected:c===c2?31n:-47n,blocks:[
      B([],[D(1,'bool','const',c),D(2,'bool','const',c2),D(3,'i64','const',31n),D(4,'i64','const',-47n)],['branch',1,1,2]),
      B([],[],['goto',3]),B([],[],['goto',3]),B([P(5,'i64',[[1,3],[2,4]]),P(6,'i64',[[1,4],[2,3]])],[],['branch',2,4,5]),B([],[],['return',5]),B([],[],['return',6]) ]});
  }
  out.push({kind:'i64',expected:64n,blocks:[B([],Array.from({length:128},(_,i)=>D(i,'i64','const',BigInt(i-63))),['return',127])]});
  out.push({kind:'bool',expected:1n,blocks:[B([],[D(0xffffffff,'bool','const',1n)],['return',0xffffffff])]});
  return out;
}
// Independent ID-state interpreter. Snapshot phi reads before writes.
function interpret(blocks){
  const values=new Map();let pc=0,pred=-1;
  const get=id=>{assert(values.has(id),'undefined ID');return values.get(id)};
  for(let fuel=0;fuel<blocks.length;fuel++){
    const b=blocks[pc];const snap=b.phis.map(p=>[p.id,get(p.incoming.find(x=>x[0]===pred)[1])]);
    for(const [id,v] of snap)values.set(id,v);
    for(const d of b.defs)values.set(d.id,d.op==='const'?d.value:get(d.value));
    const [op,a,y,n]=b.exit;if(op==='return')return get(a);
    let next;if(op==='goto')next=a;else{const c=get(a);assert(c===0n||c===1n);next=c===1n?y:n;}
    assert(next>pc&&next<blocks.length);pred=pc;pc=next;
  }throw Error('fuel exhausted');
}
// Validate bounded profile and definite initialization on every CFG path.
function validate(c){
  const bs=c.blocks;assert(['bool','i64'].includes(c.kind));assert(bs.length>=1&&bs.length<=128);
  const kinds=new Map(),preds=bs.map(()=>[]),out=[];
  const idOK=id=>Number.isInteger(id)&&id>=0&&id<=0xffffffff;
  for(const [i,b] of bs.entries()){
    for(const d of [...b.phis,...b.defs]){assert(idOK(d.id)&&!kinds.has(d.id)&&['bool','i64'].includes(d.kind));kinds.set(d.id,d.kind);}
    const [op,a,y,n]=b.exit;assert(['return','goto','branch'].includes(op));
    const next=op==='return'?[]:op==='goto'?[a]:[y,n];assert(new Set(next).size===next.length);
    for(const t of next){assert(Number.isInteger(t)&&t>i&&t<bs.length);preds[t].push(i);}
  }
  assert(kinds.size<=128&&bs[0].phis.length===0);
  const read=(id,kind,available)=>assert(kinds.get(id)===kind&&available.has(id),'bad read');
  for(const [i,b] of bs.entries()){
    assert(i===0||preds[i].length>0,'unreachable block');
    const available=i===0?new Set():new Set([...out[preds[i][0]]].filter(id=>preds[i].every(p=>out[p].has(id))));
    for(const p of b.phis){assert(p.incoming.length===preds[i].length);const seen=new Set();for(const [pred,src] of p.incoming){assert(preds[i].includes(pred)&&!seen.has(pred));seen.add(pred);read(src,p.kind,out[pred]);}}
    for(const p of b.phis)available.add(p.id);
    for(const d of b.defs){if(d.op==='copy')read(d.value,d.kind,available);else {assert(d.op==='const'&&typeof d.value==='bigint');assert(d.kind==='bool'?d.value===0n||d.value===1n:BigInt.asIntN(64,d.value)===d.value);}available.add(d.id);}
    const [op,a]=b.exit;if(op==='return')read(a,c.kind,available);if(op==='branch')read(a,'bool',available);out.push(available);
  }
  return kinds;
}
function uleb(v){let n=BigInt(v),a=[];assert(n>=0n);do{let b=Number(n&127n);n>>=7n;a.push(b|(n?128:0));}while(n);return a;}
function sleb(v){let n=BigInt(v),a=[];for(;;){let b=Number(n&127n);n>>=7n;const done=(n===0n&&(b&64)===0)||(n===-1n&&(b&64)!==0);a.push(b|(done?0:128));if(done)return a;}}
const vec=a=>[...uleb(a.length),...a.flat()];
const section=(id,p)=>[id,...uleb(p.length),...p];
const get=n=>[0x20,...uleb(n)],set=n=>[0x21,...uleb(n)],i32=n=>[0x41,...sleb(n)],i64=n=>[0x42,...sleb(n)];
const ty=k=>k==='bool'?0x7f:0x7e;
function emit(c,mutant='none'){
  const kinds=validate(c);const locals=new Map([...kinds.keys()].sort((a,b)=>a-b).map((id,i)=>[id,i+1]));
  // Local 0 is pc. Every admitted edge goes strictly forward, so an
  // ascending sequence of guarded blocks executes exactly one CFG path.
  const localDecls=vec([[1,0x7f],...[...locals.keys()].map(id=>[1,ty(kinds.get(id))])]);
  const code=[];const emitEdge=(pred,target)=>{
    for(const p of c.blocks[target].phis){const source=p.incoming.find(x=>x[0]===pred)[1];
      if(mutant!=='skip_phi')code.push(...get(locals.get(source)),...set(locals.get(p.id)));
    }
    code.push(...i32(target),...set(0));
  };
  for(const [i,b] of c.blocks.entries()){
    code.push(...get(0),...i32(i),0x46,0x04,0x40); // pc == i; if void
    for(const d of b.defs){if(d.op==='const')code.push(...(d.kind==='bool'?i32(d.value):i64(d.value)));else code.push(...get(locals.get(d.value)));code.push(...set(locals.get(d.id)));}
    const [op,a,y,n]=b.exit;
    if(op==='return')code.push(...get(locals.get(a)),0x0f);
    else if(op==='goto')emitEdge(i,a);
    else{code.push(...get(locals.get(a)));if(mutant==='invert')code.push(0x45);code.push(0x04,0x40);emitEdge(i,y);code.push(0x05);emitEdge(i,n);code.push(0x0b);}
    code.push(0x0b);
  }
  code.push(0x00,0x0b); // no fallthrough allowed
  const body=[...localDecls,...code];
  return Uint8Array.from([0,97,115,109,1,0,0,0,...section(1,[1,0x60,0,1,ty(c.kind)]),...section(3,[1,0]),...section(7,[1,3,114,117,110,0,0]),...section(10,[1,...uleb(body.length),...body])]);
}
function run(){
 const cases=corpus();let calls=0,bytes=0,branchDetected=0,branchEqual=0,phiDetected=0,phiEqual=0;
 for(const c of cases){assert.equal(interpret(c.blocks),c.expected);const b=emit(c);assert(WebAssembly.validate(b));bytes+=b.length;
  const f=new WebAssembly.Instance(new WebAssembly.Module(b)).exports.run;
  for(let i=0;i<16;i++){assert.equal(BigInt(f()),c.expected);calls++;}
  for(const mut of ['invert','skip_phi']){const m=emit(c,mut);assert(WebAssembly.validate(m));const actual=BigInt(new WebAssembly.Instance(new WebAssembly.Module(m)).exports.run());if(mut==='invert'){if(actual!==c.expected)branchDetected++;else branchEqual++;}else{if(actual!==c.expected)phiDetected++;else phiEqual++;}}
 }
 const first=cases[0];const mutations=[
  c=>{c.blocks[0].exit=['goto',0]},
  c=>{c.blocks[3].phis[0].incoming.pop()},
  c=>{c.blocks[0].defs[0].value=2n},
  c=>{c.blocks[0].defs[1].value=12345},
  c=>{c.blocks[3].defs[0].id=9},
  c=>{c.blocks[3].phis[0].incoming[0]=[1,7]},
  c=>{c.blocks[3].exit=['return',40]},
  c=>{c.blocks[0].exit=['branch',2,1,1]},
 ];
 for(const mutate of mutations){const c=structuredClone(first);mutate(c);assert.throws(()=>emit(c));}
 const result={cases:cases.length,wasmCalls:calls,bytes,branchDetected,branchEqual,phiDetected,phiEqual,malformedRejected:mutations.length};
 assert.equal(cases.length,142);assert.equal(calls,2272);assert.equal(branchDetected,116);assert.equal(branchEqual,26);
 console.log(JSON.stringify(result));
}
run();
