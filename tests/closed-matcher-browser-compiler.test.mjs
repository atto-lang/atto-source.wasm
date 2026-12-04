import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const compilerHead='a73a2cd3dbe45664c8bad08d671b47f5663895df';
const compilerTree='ff090708185378a0a7cb4a1f211b46fe23e23719';
const corpusHead='8b42f191ea69467c9958dcdf19c296aa0b5fedd7';
const corpusTree='7453e521060c6a90c94331e036b8046ca52d0047';
const required=process.env.ATTO_MATCHER_BROWSER_REQUIRED==='1';
function exact(root,head,tree){
  assert.ok(root&&isAbsolute(root),'absolute reviewed checkout required');
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:10000}).trim();
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('rev-parse','HEAD^{tree}'),tree);
  assert.equal(git('status','--porcelain','--untracked-files=no'),'');
  return git;
}
test('browser compiler ABI emits and isolates the shared closed matcher corpus',{skip:!required},async()=>{
  exact(process.env.ATTO_MATCHER_RUST_ROOT,compilerHead,compilerTree);
  const corpusRoot=process.env.ATTO_MATCHER_CORPUS_ROOT;
  const git=exact(corpusRoot,corpusHead,corpusTree);
  const corpusPath='contracts/closed-matcher-i64-v1.json';
  assert.equal(git('hash-object',corpusPath),'883ba9c7a2935a579e54abc835ee59619c1bae09');
  const corpus=JSON.parse(readFileSync(join(corpusRoot,corpusPath),'utf8'));
  assert.equal(corpus.cases.length,11);
  assert.equal(new Set(corpus.cases.map(c=>c.id)).size,11);
  const file=process.env.ATTO_MATCHER_COMPILER_WASM,digest=process.env.ATTO_MATCHER_COMPILER_SHA256;
  assert.ok(file&&isAbsolute(file));assert.match(digest??'',/^[a-f0-9]{64}$/);
  const bytes=readFileSync(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
  await verifyCompilerBytes(bytes,digest,bytes.length);
  const compiler=await createCompiler(bytes);
  const runner=fileURLToPath(new URL('../scripts/run-bounded-exception-bang-guest.mjs',import.meta.url));
  const observe=(r,id)=>{
    assert.equal(r.ok,true,id+' '+JSON.stringify(r.diagnostics));assert.equal(r.diagnostics.length,0);
    assert.ok(WebAssembly.validate(r.wasm));
    const child=spawnSync(process.execPath,['--max-old-space-size=128',runner],{input:r.wasm,encoding:'utf8',timeout:5000,maxBuffer:64*1024,env:{PATH:process.env.PATH??'',NODE_OPTIONS:''}});
    assert.ifError(child.error);assert.equal(child.status,0,id+' '+child.stderr);
    assert.deepEqual(JSON.parse(child.stdout),{scope:'ISOLATED_COMPILED_GUEST',value:'42',stdout:'',panic_code:'0'},id);
  };
  let positive=0,reject=0,recoveries=0;
  const recovery=corpus.cases.find(c=>c.id==='first');
  for(const c of corpus.cases){
    const r=compiler.compile(c.source,'wasm');
    if(c.reject){
      assert.equal(r.ok,false,c.id);assert.equal('wasm' in r,false,c.id);assert.equal('esm' in r,false,c.id);
      assert.match(r.diagnostics.map(d=>d.message).join('\n'),new RegExp(c.reject,'i'),c.id);
      reject++;
      observe(compiler.compile(recovery.source,'wasm'),'recovery after '+c.id);recoveries++;
    }else{observe(r,c.id);positive++;}
  }
  assert.deepEqual({positive,reject,recoveries},{positive:7,reject:4,recoveries:4});
  console.log('BROWSER_CLOSED_MATCHER_RECEIPT',JSON.stringify({positive,reject,recoveries,compilerHead,compilerTree,corpusHead,corpusTree,digest,scope:'delegated Rust browser Wasm compiler, isolated Node guest; no distribution approval'}));
});
