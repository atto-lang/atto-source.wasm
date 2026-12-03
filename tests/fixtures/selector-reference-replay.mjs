import {selectorCases} from './conditional-return-selector-corpus.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
const cases=selectorCases().filter(c=>c.expect==='accept');
for(const opt of [0,2]){
 const bytes=fs.readFileSync(`selector-O${opt}.wasm`), mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
 const {set_key,validate,choose}=new WebAssembly.Instance(mod).exports;
 let comparisons=0,controls=0;
 function check(keys,k,fallback,want){keys.forEach((v,i)=>assert.equal(set_key(i,v),1));assert.equal(validate(keys.length),1);assert.equal(choose(k,fallback,keys.length),want);comparisons++;}
 for(const c of cases){const m=/(?:\^\?=|return\?=)\[([^\]]+)\] candidate; return (-?\d+);.*\n.*choose\((-?\d+)\)/.exec(c.source);assert.ok(m);const keys=m[1].split(',').map(BigInt),k=BigInt(m[3]),f=BigInt(m[2]),want=BigInt(c.expectedReturn);check(keys,k,f,want);check([...keys].reverse(),k,f,want);}
 // Systematic high-word collisions: every pair has the same low 32 bits.
 for(let low=0n;low<4096n;low++){const k=low+(1n<<32n),f=-999999n;check([low],k,f,f);check([k],k,f,k);check([low,k],k,f,k);}
 for(const n of [-1,0,65,2147483647]){assert.equal(validate(n),0);assert.equal(choose(0n,-999999n,n),-999999n);controls++;}
 set_key(0,7n);set_key(1,7n);assert.equal(validate(2),0);controls++;
 assert.equal(set_key(-1,0n),0);assert.equal(set_key(64,0n),0);controls+=2;
 console.log(JSON.stringify({opt,comparisons,controls,imports:0,sha256:crypto.createHash('sha256').update(bytes).digest('hex')}));
}
