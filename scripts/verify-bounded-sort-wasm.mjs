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
 assert.deepEqual(WebAssembly.Module.imports(m),[{module:'atto',name:'print_i64',kind:'function'},{module:'atto',name:'print_newline',kind:'function'}]);
 const ex=WebAssembly.Module.exports(m);
 assert.ok(ex.some(x=>x.name==='main'&&x.kind==='function'));
 assert.ok(ex.some(x=>x.name==='panic_code'&&x.kind==='global'));
 assert.ok(ex.every(x=>['main','panic_code','memory','__atto_sequence_run'].includes(x.name)));
 let stdout='';const inst=new WebAssembly.Instance(m,{atto:{print_i64(v){stdout+=String(v);},print_newline(){stdout+='\n';}}});
 assert.equal(inst.exports.panic_code.value,0);
 if(panic){assert.throws(()=>inst.exports.main(),WebAssembly.RuntimeError);panics++;}
 else{inst.exports.main();positives++;}
 assert.equal(inst.exports.panic_code.value,panic);assert.equal(stdout,expected);
}
function reject(src){assert.equal(compile(src),null);negatives++;}
function source(xs,op,selector=0,pre='',decl='val Array<int> slots'){
 const seq=decl.startsWith('val')?'['+xs.join(',')+']':'tuple('+xs.join(',')+')';
 return 'fnc selector(): int {return '+selector+';} pub fnc main(): void {'+decl+' = '+seq+'; val int index = selector(); '+pre+op+' '+xs.map((_,i)=>'stdio.println(slots['+i+']);').join(' ')+' return;}';
}
const oracle=(a,d=false)=>a.slice().sort((x,y)=>x===y?0:(x<y?-1:1)*(d?-1:1)).join('\n')+'\n';
for(const [id,sha,expected] of [
 ['bounded-i64-static-ascending','511767f5b6be97278ffe634f4be7a478d93347a2','-1\n-1\n0\n2\n3\n'],
 ['bounded-i64-generic-descending','fb47cbdb4eabdf5c0238419b797eedcc74355b77','3\n2\n0\n-1\n-1\n'],
 ['bounded-i64-immutable-tuple-reject','23b7bde38805261606e69a43999acc639b24b2e8',null]]){
 const b=readFileSync(join(root,id+'.atto'));assert.equal(blob(b),sha);
 const src=new TextDecoder('utf-8',{fatal:true}).decode(b);
 if(expected===null)reject(src);else guest(src,expected);
}
for(let n=1,p=3;n<=5;n++,p*=3)for(let c=0;c<p;c++){
 let k=c;const a=[];for(let i=0;i<n;i++){a.push(BigInt(k%3-1));k=Math.floor(k/3);}
 guest(source(a,'Integer.sort(slots);'),oracle(a));guest(source(a,'slots.sort_desc();'),oracle(a,true));
}
const a=[9223372036854775807n,-9223372036854775808n,0n,-1n,2n,1n,4n,3n,6n,5n,8n,7n,10n,9n,-9n,0n];
guest(source(a,'slots.sort();'),oracle(a));
for(const i of [-1n,3n,9223372036854775807n,-9223372036854775808n])guest(source([3n,1n,2n],'slots.sort();',i,'slots[index] = -7; '),'',10);
for(const op of ['Integer.sort(pair);','Integer.sort(slots,slots);','Integer.sort();','Integer.sort_desc(slots);','Boolean.sort(slots);','slots.sort(index);','slots.sort_by(index);','slots.sort_desc(index);','slots.sort;','slots.sort(); slots.unknown();'])reject(source([3n,1n],op));
for(const op of ['Integer.sort(slots);','slots.sort();','slots.sort_desc();'])reject(source([3n,1n],op,0,'','const slots'));
reject(source([3n,1n],'slots.sort();',0,'','val Array<bool> slots'));
assert.deepEqual([positives,negatives,panics],[729,15,4]);
console.log(JSON.stringify({status:'PASS',scope:'Rust compiler built to wasm32; browser ABI, not independent compiler',compiler_sha256:digest,positives,negatives,panics,shared_fixtures:3}));
