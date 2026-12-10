import assert from 'node:assert/strict';
import fs from 'node:fs';
// Independent bounded transaction oracle. State: phase, resource, fault, physical release, publication.
const ops=['begin','issue','fail','take','fence','release','fault','reconcile','finish','publish','wrong_episode','foreign_receipt','stale_cas'];
const initial=[0,0,0,0,0];
const key=s=>s.join(',');
function advance(s,op,mutation='') {
    const [p,r,f,d,v]=s;
    switch(op) {
        case 0: return p===0?[1,r,f,d,v]:null;
        case 1: return p===1&&r===0?[2,1,f,d,v]:null;
        case 2: return p===1?[4,r,f,d,v]:null;
        case 3: return p===2&&r===1?[3,2,f,d,v]:null;
        case 4: return r===4?null:[p,r===3&&mutation!=='reset_release'?3:2,f,d,v];
        case 5: return r===2&&(!f||mutation==='refund_fault')?[p,3,f,1,v]:null;
        case 6: return r===2&&!f?[p,r,1,d,v]:null;
        case 7: return (p===2||p===3)&&(r===3||mutation==='fence_is_receipt'&&r===2)?[4,r,f,d,v]:null;
        case 8: return p===3&&r===3?[4,r,f,d,v]:null;
        case 9: return p===2&&(r===1||mutation==='publish_fenced'&&r===2)?[4,4,f,d,1]:null;
        case 10: return mutation==='wrong_episode'&&(p===2||p===3)&&r===3?[4,r,f,d,v]:null;
        case 11: return mutation==='foreign_receipt'&&(p===2||p===3)&&r===2?[4,r,f,d,v]:null;
        case 12: return null;
    }
}
function valid(s,op,n) {
    const [p,r,f,d,v]=n;
    if((r===3)!==Boolean(d)|| (r===4)!==Boolean(v)||d&&v||f&&d||f&&v)return false;
    if((s[0]===2||s[0]===3)&&p===4&&!d&&!v)return false;
    if(n[0]===4&&s[0]!==4&&(op===10||op===11))return false;
    if(s[1]===3&&r!==3)return false;
    if(s[1]===2&&r===4)return false;
    return true;
}
const modules=[];
for(const path of process.argv.slice(2)) {
    const module=await WebAssembly.compile(fs.readFileSync(path));
    assert.equal(WebAssembly.Module.imports(module).length,0);
    modules.push((await WebAssembly.instantiate(module)).exports);
}
function packed(s){return s[0]|(s[1]<<3)|(s[2]<<6)|(s[3]<<7)|(s[4]<<8);}
function explore(mutation='',checkWasm=false){
    const seen=new Map([[key(initial),{state:initial,path:[]}]]), queue=[seen.get(key(initial))];
    let transitions=0,accepted=0,violations=0,first;
    for(let i=0;i<queue.length;++i){const {state,path}=queue[i];for(let op=0;op<ops.length;++op){
        ++transitions; const n=advance(state,op,mutation); if(n){++accepted;if(!valid(state,op,n)){++violations;first??=[...path,op].map(j=>ops[j]);}if(!seen.has(key(n))){const row={state:n,path:[...path,op]};seen.set(key(n),row);queue.push(row);}}
        if(checkWasm)for(const w of modules){w.reset();for(const j of path)assert.equal(w.step(j),1);assert.equal(w.snapshot(),packed(state));assert.equal(w.step(op),Number(n!==null));assert.equal(w.snapshot(),packed(n??state));}
    }}return {states:seen.size,transitions,accepted,violations,first};
}
const normal=explore('',true);assert.equal(normal.violations,0);console.log('PASS RELEASE_MODEL',JSON.stringify(normal),`wasm_modules=${modules.length}`);
for(const m of ['reset_release','refund_fault','fence_is_receipt','publish_fenced','wrong_episode','foreign_receipt']){const r=explore(m);assert(r.violations>0,m);console.log('DETECTED',m,JSON.stringify(r));}
