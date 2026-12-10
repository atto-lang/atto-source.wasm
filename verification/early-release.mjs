import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]));
const max=(1n<<64n)-1n,values=[0n,1n,2n,3n,7n,255n,1n<<32n,(1n<<63n)-1n,1n<<63n,max-1n,max];
let cases=0,changed=0,invalid=0;
for(const cap of values)for(const used of values)for(const bytes of values)for(const req of values){
    const ok=used<=cap&&bytes>0n&&bytes<=used;
    const before=used+req<=cap,after=used-bytes+req<=cap;
    const expected=ok?(+before|(+after<<1)):-1;
    assert.equal(instance.exports.quota(cap,used,bytes,req),expected);
    cases++;if(!ok)invalid++;else if(before!==after)changed++;
}
assert.ok(changed>0);
console.log(`PASS cases=${cases} invalid=${invalid} changed=${changed}`);
