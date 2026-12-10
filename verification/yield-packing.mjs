import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]));
const w=instance.exports,f=new BigUint64Array(w.memory.buffer,w.frame_ptr(),18),l=new BigUint64Array(w.memory.buffer,w.local_ptr(),16);
const sentinel=0xabcdef1234567890n;
const slots=m=>Array.from({length:16},(_,i)=>i).filter(i=>m&(1<<i));
let masks=0,pairs=0,denials=0;
function check(mask,cap,seed){
    const selected=slots(mask),values=Array.from({length:16},(_,i)=>BigInt(seed*32+i+1));
    f.fill(sentinel);l.set(values);
    assert.equal(w.save(mask,cap),1);
    assert.deepEqual([...f],[sentinel,...selected.map(i=>values[i]),...Array(cap-selected.length).fill(0n),...Array(17-cap).fill(sentinel)]);
    l.fill(sentinel);assert.equal(w.restore(mask,cap),1);
    assert.deepEqual([...l],values.map((v,i)=>selected.includes(i)?v:0n));
    if(selected.length){
        const before=[...f],old=[...l];
        assert.equal(w.save(mask,selected.length-1),0);assert.equal(w.restore(mask,selected.length-1),0);
        assert.deepEqual([...f],before);assert.deepEqual([...l],old);denials++;
    }
}
for(let m=0;m<65536;m++){check(m,slots(m).length,m);masks++;}
for(let a=0;a<256;a++)for(let b=0;b<256;b++){
    const cap=Math.max(slots(a).length,slots(b).length);
    check(a,cap,a);check(b,cap,b+256);pairs++;
}
for(const [m,c] of [[65536,16],[0,17],[65535,0]]){
    const before=[...f],old=[...l];assert.equal(w.save(m,c),0);assert.equal(w.restore(m,c),0);assert.deepEqual([...f],before);assert.deepEqual([...l],old);denials++;
}
console.log(`PASS masks=${masks} pairs=${pairs} denials=${denials}`);
