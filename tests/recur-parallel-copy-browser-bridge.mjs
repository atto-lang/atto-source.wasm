import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
function* cases(){
 const maps=[];
 for(let n=1;n<=3;n++)for(let x=0;x<(n+1)**n;x++){
  let q=x;maps.push(Array.from({length:n},()=>{const r=q%(n+1);q=Math.floor(q/(n+1));return r}));
 }
 maps.push([1,0,3,2],[1,2,3,0],[1,0,3,2,5,4],[1,1,1,6,0,4]);
 for(const refs of maps)for(const rounds of [1,3]){
  const n=refs.length,names=Array.from({length:n},(_,i)=>'a'+i),initial=names.map((_,i)=>i+1);
  let values=initial.slice();
  for(let k=0;k<rounds;k++)values=refs.map(r=>r===n?7:values[r]);
  const source='pub fnc main():int { return loop (val i:int=0,'+names.map((v,i)=>'val '+v+':int='+initial[i]).join(',')+') { if i >= '+rounds+' { break '+names.map((v,i)=>v+'*'+10**i).join('+')+'; } recur(i+1,'+refs.map(r=>r===n?'7':names[r]).join(',')+'); }; }';
  yield {source,expected:BigInt(values.reduce((s,v,i)=>s+v*10**i,0))};
 }
}
function execute(bytes,expected,source){
 assert.ok(WebAssembly.validate(bytes),source);
 const module=new WebAssembly.Module(bytes);
 assert.deepEqual(WebAssembly.Module.imports(module),[],source);
 const guest=new WebAssembly.Instance(module,{});
 assert.equal(guest.exports.main(),expected,source);
 assert.equal(guest.exports.panic_code.value,0,source);
}

const path=process.env.ATTO_BROWSER_COMPILER,digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
assert.ok(path);assert.match(digest??'',/^[0-9a-f]{64}$/);
const bytes=readFileSync(path);
assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
await verifyCompilerBytes(bytes,digest,bytes.length);
const compiler=await createCompiler(bytes);
let count=0;
for(const {source,expected} of cases()){
 const result=compiler.compile(source);
 assert.equal(result.ok,true,JSON.stringify(result.diagnostics));
 execute(result.wasm,expected,source);count++;
}
assert.equal(count,158);
console.log('WASM_BRIDGE_RECUR_COPY_PASS delegated_rust_compiler='+count);
