import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]));
const w=instance.exports,max=(1n<<64n)-1n;
let cases=0,accepted=0;
for(const d of [1n,2n])for(const e of [1n,2n])for(const g of [1n,2n,max-1n,max])for(const o of [1n,2n])for(const p of [1n,2n,3n]){
    const state=[d,e,g,o,p,e];
    for(const rd of [0n,1n,2n])for(const re of [0n,1n,2n])for(const rg of [0n,1n,2n,max-1n,max])for(const ro of [0n,1n,2n])for(const rp of [0n,1n,2n,3n])for(const ce of [0n,1n,2n]){
        const r=[rd,re,rg,ro,rp,ce],ok=state.every((v,i)=>v===r[i]);
        assert.equal(w.validate(...state,...r),+ok);cases++;accepted+=+ok;
    }
}
for(const g of [0n,1n,2n,1n<<63n,max-1n,max])assert.equal(BigInt.asUintN(64,w.advance(g)),g===max?0n:g+1n);
assert.equal(cases,155520);assert.equal(accepted,96);
console.log(`PASS cases=${cases} accepted=${accepted} generation_checks=6`);
