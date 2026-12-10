import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]),{});
const {reset,step,used}=instance.exports;
const radix=18,histories=radix**4;
const hash=createHash('sha256');let accepted=0,denied=0;
for(let h=0;h<histories;h++){
  reset();let code=h,row=String(h);
  for(let j=0;j<4;j++){
    const action=code%radix;code=Math.floor(code/radix);
    const ok=step(action);assert.ok(ok===0||ok===1);
    if(ok)accepted++;else denied++;
    row+='\t'+ok;
    for(let n=0;n<6;n++)for(let p=0;p<2;p++)row+=','+used(n,p);
  }
  hash.update(row+'\n');
}
const digest=hash.digest('hex');
assert.deepEqual([accepted,denied,digest],[133524,286380,'15b567505ebbe820d9af35bdb71ec495b41fd3f7c45cf8ed00f1bb846fbca913']);
reset();assert.equal(step(-1),-1);assert.equal(step(18),-1);assert.equal(used(-1,0),-1);assert.equal(used(0,2),-1);
assert.equal(used(0,0),0);assert.equal(used(0,1),0);
console.log(`CBC_TREE_WASM_PASS histories=${histories} operations=${histories*4} accepted=${accepted} denied=${denied} digest=${digest}`);
