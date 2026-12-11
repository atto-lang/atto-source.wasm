import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]),{});
const {boundary,run,cell}=instance.exports;
if(boundary()!==1)throw Error('boundary');
const charge=createHash('sha256'),full=createHash('sha256');
let accepted=0,denied=0,stale=0;
for(let h=0;h<104976;h++){
  stale+=run(h);let a=String(h),b=a;
  for(let k=0;k<4;k++){
    const row=Array.from({length:21},(_,j)=>cell(k,j));
    if(row[0]===1)accepted++;else if(row[0]===0)denied++;else throw Error('decision');
    a+='\t'+row.slice(0,13).join(',');b+='\t'+row.join(',');
  }
  charge.update(a+'\n');full.update(b+'\n');
}
const hashes=[charge.digest('hex'),full.digest('hex')];
if(accepted!==133524||denied!==286380||stale!==2320||hashes[0]!=='15b567505ebbe820d9af35bdb71ec495b41fd3f7c45cf8ed00f1bb846fbca913'||hashes[1]!=='81b5a328d023c514e205324652befbb008b3ed38394a93f2808b78b61bc81056')throw Error(JSON.stringify({accepted,denied,stale,hashes}));
console.log(JSON.stringify({accepted,denied,stale,hashes}));
