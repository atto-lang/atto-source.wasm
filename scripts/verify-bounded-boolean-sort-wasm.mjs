// Verify a supplied, digest-pinned browser compiler artifact; no download or publication.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const [path,root,digest]=process.argv.slice(2);
assert.equal(process.argv.length,5);
assert.match(digest,/^[a-f0-9]{64}$/);
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const bytes=readFileSync(path);assert.equal(hash(bytes),digest);
const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
const api=new WebAssembly.Instance(mod,{}).exports;assert.equal(api.abi_version(),2);
const enc=new TextEncoder();
let positives=0,negatives=0,panics=0;
function compile(source){
 const b=enc.encode(source);assert.ok(b.length<=api.input_capacity());
 const mem=new Uint8Array(api.memory.buffer),p=api.input_ptr()>>>0;
 assert.ok(p<=mem.length&&b.length<=mem.length-p);mem.set(b,p);
 const status=api.compile(b.length),n=api.result_length()>>>0;
 if(status!==0){assert.equal(status,1);assert.equal(n,0);return null;}
 const result=new Uint8Array(api.memory.buffer),q=api.result_ptr()>>>0;
 assert.ok(n>0&&n<=1048576&&q<=result.length&&n<=result.length-q);
 const out=result.slice(q,q+n);assert.ok(WebAssembly.validate(out));return out;
}
function guest(src,expected,panic=0){
 const first=compile(src);assert.ok(first,'guest rejected');assert.deepEqual(compile(src),first);
 const m=new WebAssembly.Module(first);
 assert.deepEqual(WebAssembly.Module.imports(m),[{module:'atto',name:'print_bool',kind:'function'},{module:'atto',name:'print_newline',kind:'function'}]);
 const ex=WebAssembly.Module.exports(m);
 assert.ok(ex.some(x=>x.name==='main'&&x.kind==='function'));
 assert.ok(ex.some(x=>x.name==='panic_code'&&x.kind==='global'));
 assert.ok(ex.every(x=>['main','panic_code','memory','__atto_sequence_run'].includes(x.name)));
 let stdout='';const inst=new WebAssembly.Instance(m,{atto:{print_bool(v){assert.ok(v===0||v===1);stdout+=v?'true':'false';},print_newline(){stdout+='\n';}}});
 assert.equal(inst.exports.panic_code.value,0);
 if(panic){assert.throws(()=>inst.exports.main(),WebAssembly.RuntimeError);panics++;}
 else{inst.exports.main();positives++;}
 assert.equal(inst.exports.panic_code.value,panic);assert.equal(stdout,expected);
}
function reject(src){assert.equal(compile(src),null);negatives++;}
function source(xs,op,selector=0,pre='',decl='val Array<bool> slots'){
 const seq=decl.startsWith('val')?'['+xs.join(',')+']':'tuple('+xs.join(',')+')';
 return 'fnc selector(): int {return '+selector+';} pub fnc main(): void {'+decl+' = '+seq+'; val int index = selector(); '+pre+op+' '+xs.map((_,i)=>'stdio.println(slots['+i+']);').join(' ')+' return;}';
}
const oracle=(a,d=false)=>{const ones=a.filter(Boolean).length,b=[...Array(a.length-ones).fill(false),...Array(ones).fill(true)];return (d?b.reverse():b).join('\n')+'\n';};
for(const [id,sha,expected] of [
 ['bounded-bool-static-ascending','de5ab2d921a396c3aa39594dd2d538895c78b682','false\nfalse\ntrue\ntrue\n'],
 ['bounded-bool-instance-descending','5e876edd4d639229ffa351d1154f268a0856fef4','true\ntrue\nfalse\nfalse\n'],
 ['bounded-bool-immutable-tuple-reject','339496f8a78c3c19f243f1a53cdb0326f39d4134',null]]){
 const b=readFileSync(join(root,id+'.atto'));assert.equal(blob(b),sha);
 const src=new TextDecoder('utf-8',{fatal:true}).decode(b);
 if(expected===null)reject(src);else guest(src,expected);
}
for(let n=1;n<=7;n++)for(let k=0;k<2**n;k++){
 const a=Array.from({length:n},(_,i)=>Boolean(k&(1<<i)));
 guest(source(a,'Boolean.sort(slots);'),oracle(a));
 guest(source(a,'slots.sort_desc();'),oracle(a,true));
}
const a=Array.from({length:16},(_,i)=>i%2===0);
guest(source(a,'slots.sort();'),oracle(a));
for(let i=0;i<3;i++){const a=[true,false,true];a[i]=false;guest(source([true,false,true],'slots.sort(); slots.sort_desc();',i,'slots[index] = false; '),oracle(a,true));}
for(const i of [-1n,3n,9223372036854775807n,-9223372036854775808n])guest(source([true,false,true],'slots.sort();',i,'slots[index] = false; '),'',10);
for(const op of ['Integer.sort(slots);','Boolean.sort(pair);','Boolean.sort(slots,slots);','slots.sort(index);','slots[index] = 0;','slots[index] = -1;','slots.sort_by(index);'])reject(source([true,false],op));
reject(source([0,true],'slots.sort();'));reject(source([true,0],'slots.sort();',0,'','val Array<int> slots'));
reject(source([true,false],'slots.sort();',0,'','const slots'));
reject(source(Array(17).fill(false),'slots.sort();'));
reject(source([true,false],'Boolean.sort(slots);').replaceAll(/\bindex\b/g,'Boolean'));
assert.deepEqual([positives,negatives,panics],[514,13,4]);
console.log(JSON.stringify({status:'BROWSER_BOOLEAN_SORT_PASS',compiler_sha256:digest,positives,negatives,panics,shared_fixtures:3,scope:'Rust compiler built to wasm32; browser ABI, not independent compiler'}));
