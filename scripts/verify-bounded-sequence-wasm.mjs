// Actual wasm32 compiler ABI -> emitted guest modules; not a second frontend.
// An explicit artifact digest is required, never download or publish binaries.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
const [compiler,sha,fixtureDir]=process.argv.slice(2);
assert.match(sha??'',/^[a-f0-9]{64}$/);assert.ok(compiler&&fixtureDir);
const digest=b=>createHash('sha256').update(b).digest('hex');
const root=resolve(fixtureDir),manifestBytes=readFileSync(join(root,'manifest.json'));
const manifestBlob=createHash('sha1').update('blob '+manifestBytes.length+'\0').update(manifestBytes).digest('hex');
assert.equal(manifestBlob,'0fa88805ab0d5a84046a2fee1d5dec70e7cb526e','shared sequence manifest mismatch');
const manifest=JSON.parse(manifestBytes.toString('utf8'));assert.equal(manifest.cases.length,12);

const bytes=readFileSync(compiler);assert.equal(digest(bytes),sha);
const mod=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(mod),[]);
const api=new WebAssembly.Instance(mod,{}).exports;assert.equal(api.abi_version(),2);
const inputs=[...Array.from({length:41},(_,i)=>BigInt(i-20)),-9223372036854775808n,-4294967296n,-2147483649n,-256n,255n,256n,2147483648n,4294967296n,9223372036854775807n];
function compile(source){
 const ptr=api.input_ptr(),mem=new Uint8Array(api.memory.buffer);
 assert.ok(source.length<=api.input_capacity()&&ptr>=0&&ptr+source.length<=mem.length);
 mem.set(source,ptr);
 assert.equal(api.compile(source.length),0,'compiler rejected exact source');
 const output=new Uint8Array(api.memory.buffer),p=api.result_ptr(),n=api.result_length();
 assert.ok(n>0&&n<=1048576&&p>=0&&p+n<=output.length);
 return output.slice(p,p+n);
}
function execute(module,input){
 let stdout='';
 const inst=new WebAssembly.Instance(module,{atto:{print_i64(v){stdout+=String(v);},print_newline(){stdout+='\n';}}});
 assert.equal(inst.exports.panic_code.value,0);
 let failed=false;
 try{if(input===undefined)inst.exports.main();else inst.exports.__atto_sequence_run(input);}
 catch(e){assert.ok(e instanceof WebAssembly.RuntimeError);failed=true;}
 return {failed,stdout,panic:inst.exports.panic_code.value};
}
let pos=0,neg=0,accepted=0,rejected=0;
for(const c of manifest.cases){
 assert.match(c.id,/^[a-z0-9-]+$/);assert.equal(c.path,c.id+'.atto');
 const source=readFileSync(join(root,c.path));
 assert.equal(createHash('sha1').update('blob '+source.length+'\0').update(source).digest('hex'),c.blob);
 const guest=compile(source);assert.deepEqual(guest,compile(source),'repeat compilation differs');
 const module=new WebAssembly.Module(guest);
 for(const i of WebAssembly.Module.imports(module))assert.ok(i.module==='atto'&&i.kind==='function'&&['print_i64','print_newline'].includes(i.name));
 assert.deepEqual(WebAssembly.Module.exports(module).map(e=>[e.name,e.kind]),[['main','function'],['__atto_sequence_run','function'],['panic_code','global']]);
 const g=execute(module);
 if(c.expected.kind==='stdout'){assert.deepEqual(g,{failed:false,stdout:c.expected.value,panic:0});pos++;}
 else{assert.deepEqual(g,{failed:true,stdout:c.expected.stdoutBeforeFailure,panic:10});neg++;}
 console.log(JSON.stringify({id:c.id,compiler_sha256:sha,guest_sha256:digest(guest),...g}));
 if(c.expected.kind==='stdout')for(const i of inputs){
  let expected=null;
  if(c.id==='array-write-frame'&&i>=0n&&i<3n){const a=[11,22,33];a[Number(i)]=42;expected=[a[0],42,a[2]].join('\n')+'\n';}
  if(c.id==='tuple-dynamic-read'&&i>=0n&&i<2n)expected=[11,42][Number(i)]+'\n';
  const r=execute(module,i);
  if(expected===null){assert.deepEqual(r,{failed:true,stdout:'',panic:10});rejected++;}
  else{assert.deepEqual(r,{failed:false,stdout:expected,panic:0});accepted++;}
 }
}
assert.deepEqual([pos,neg,accepted,rejected],[2,10,5,95]);
console.log('WASM_COMPILER_SEQUENCE_PASS closed=12 external=100 compiler_abi=2 independent_frontend=false');
