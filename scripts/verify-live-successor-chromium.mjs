// Execute the existing canonical Node corpus verbatim in a real module Worker.
// Only the assertion implementation and compiler-byte delivery differ.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const [compilerPath,digest,playwrightPath,chromePath]=process.argv.slice(2);
assert.equal(process.argv.length,6);
const compiler=await readFile(compilerPath);
assert.equal(createHash('sha256').update(compiler).digest('hex'),digest);
const {chromium}=await import(pathToFileURL(playwrightPath).href);
const donor=await readFile(new URL('./verify-live-successor-cleanup-browser.mjs',import.meta.url),'utf8');
const start=donor.indexOf('const source='),end=donor.indexOf("console.log('DELEGATED_COMPILER_SHA256=");
assert(start>=0&&end>start);
const driver=donor.slice(start,end);
assert(driver.includes('BROWSER_LIVE_SUCCESSOR_CLEANUP_PASS'));
const bridge=await readFile(new URL('../src/canonical-browser-compiler.mjs',import.meta.url));
const unicode=await readFile(new URL('../src/source-unicode-identifiers.mjs',import.meta.url));
const worker = `
import {createCompiler,verifyCompilerBytes} from './canonical-browser-compiler.mjs';
function fail(msg){throw new Error(msg);}
function equal(a,b){if(!Object.is(a,b))fail('equality: '+String(a)+' != '+String(b));}
function deep(a,b){
 if(Object.is(a,b))return;
 if((Array.isArray(a)&&Array.isArray(b))||(a instanceof Uint8Array&&b instanceof Uint8Array)){
   equal(a.length,b.length);for(let i=0;i<a.length;i++)deep(a[i],b[i]);return;
 }
 fail('deep equality');
}
const assert=Object.assign((v,msg)=>{if(!v)fail(msg||'assertion');},{
 equal,notEqual(a,b){if(Object.is(a,b))fail('unexpected equality');},
 deepEqual:deep,throws(fn,type){try{fn();}catch(e){if(e instanceof type)return;throw e;}fail('expected throw');}
});
const compilerBytes=new Uint8Array(await (await fetch('./compiler.wasm')).arrayBuffer());
await verifyCompilerBytes(compilerBytes,'${digest}',${compiler.length});
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(compilerBytes)),[]);
const c=await createCompiler(compilerBytes);
${driver}
const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',compiled.wasm)),v=>v.toString(16).padStart(2,'0')).join('');
postMessage({histories,reuses,stale,guest:hash,worker:self instanceof DedicatedWorkerGlobalScope});
`;
const files=new Map([
 ['/', ['text/html','<!doctype html><meta charset="utf-8"><title>Atto qualification</title>']],
 ['/worker.mjs',['text/javascript',worker]], ['/compiler.wasm',['application/wasm',compiler]],
 ['/canonical-browser-compiler.mjs',['text/javascript',bridge]], ['/source-unicode-identifiers.mjs',['text/javascript',unicode]]
]);
const server=createServer((req,res)=>{const item=files.get(req.url);if(!item){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':item[0],'Cache-Control':'no-store'});res.end(item[1]);});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
let browser;
try{
 browser=await chromium.launch({executablePath:chromePath,headless:true});
 const page=await browser.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port);
 const result=await page.evaluate(()=>new Promise((resolve,reject)=>{
   const worker=new Worker('/worker.mjs',{type:'module'});
   const timer=setTimeout(()=>{worker.terminate();reject(new Error('worker timeout'));},60000);
   worker.onmessage=e=>{clearTimeout(timer);worker.terminate();resolve(e.data);};
   worker.onerror=e=>{clearTimeout(timer);worker.terminate();reject(new Error(e.message));};
 }));
 assert.deepEqual(result,{histories:576,reuses:2304,stale:16,guest:'3f1d7365a90829f18356054b3e554d10db940087c222dd54a7d8b999e1553900',worker:true});
 console.log('CHROMIUM_WORKER_LIVE_SUCCESSOR_PASS histories=576 reuses=2304 stale=16');
 console.log('CHROMIUM_VERSION='+browser.version()+' COMPILER_SHA256='+digest+' GUEST_SHA256='+result.guest);
}finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
