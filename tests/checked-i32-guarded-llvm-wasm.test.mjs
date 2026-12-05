// Explicit qualification harness, not the existing i64 production bridge.
// Trusted, pinned LLVM binary compiles actual identical source; Clang links
// the compiler's actual emitted i32 IR to Wasm. No host arithmetic fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const bytes=await readFile(new URL('./fixtures/checked-i32-guarded-guest-v1.json',import.meta.url));
const corpus=JSON.parse(bytes);
assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),'feb5b7b3ddeb226af4a96005c87be33821390470');
const compiler=process.env.ATTO_CHECKED_I32_LLVM;
const required=process.env.ATTO_CHECKED_I32_WASM_REQUIRED==='1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const run=(bin,args)=>spawnSync(bin,args,{encoding:'utf8',timeout:40000,maxBuffer:2*1024*1024});
test('actual checked-i32 source to LLVM to Wasm',async t=>{
  if(!compiler){if(required)assert.fail('real pinned LLVM compiler required');t.skip('not executed: missing pinned compiler');return;}
  const pinned=process.env.ATTO_CHECKED_I32_LLVM_SHA256;
  assert.match(pinned??'',/^[a-f0-9]{64}$/);
  const binary=resolve(compiler);
  assert.equal(sha(await readFile(binary)),pinned);
  const dir=await mkdtemp(join(tmpdir(),'atto-guarded-i32-wasm-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let values=0,traps=0,denials=0;
  async function emit(c,mode){
    const source=join(dir,c.id+'.atto');
    await writeFile(source,c.source);
    const result=run(binary,[mode?'--experimental-static-checked-i32-v1':'--experimental-checked-i32-v1',source]);
    assert.ifError(result.error);assert.equal(result.signal,null);
    assert.equal(sha(await readFile(source)),sha(Buffer.from(c.source)));
    return result;
  }
  async function wasm(c,mode,opt){
    const r=await emit(c,mode);
    assert.equal(r.status,0,r.stderr);
    assert.match(r.stdout,/^define\s+i32\s+@main\(i32\b/m);
    const ir=join(dir,c.id+'.ll'),out=join(dir,c.id+'.wasm');
    await writeFile(ir,r.stdout);
    const link=run(process.env.CLANG||'clang',['--target=wasm32','-O'+opt,'-nostdlib','-Wl,--no-entry','-Wl,--export=main','-Wl,--initial-memory=131072','-Wl,--max-memory=131072','-x','ir',ir,'-o',out]);
    assert.ifError(link.error);assert.equal(link.status,0,link.stderr);
    const b=await readFile(out);assert.ok(b.length<1024*1024);
    const m=new WebAssembly.Module(b);
    assert.deepEqual(WebAssembly.Module.imports(m),[]);
    assert.ok(WebAssembly.Module.exports(m).some(e=>e.name==='main'&&e.kind==='function'));
    const {exports}=await WebAssembly.instantiate(m,{});
    assert.equal(typeof exports.main,'function');
    return exports.main;
  }
  assert.equal(corpus.positive.length,10);assert.equal(corpus.negative.length,8);
  for(const c of corpus.positive)for(const mode of [false,true])for(const opt of [0,2]){
    const main=await wasm(c,mode,opt);
    for(let i=0;i<corpus.vectors.length;i++){assert.equal(main(corpus.vectors[i]),c.expected[i],c.id);values++;}
  }
  for(const c of corpus.negative){
    for(const opt of [0,2]){
      const main=await wasm(c,false,opt);
      assert.throws(()=>main(c.overflowWitness),WebAssembly.RuntimeError,c.id);traps++;
    }
    const r=await emit(c,true);assert.equal(r.status,1);assert.equal(r.stdout,'');assert.match(r.stderr,/E_CHECKED_I32_UNPROVEN/);denials++;
  }
  assert.equal(sha(await readFile(binary)),pinned);
  assert.deepEqual([values,traps,denials],[360,16,8]);
  console.log('WASM_GUARDED_I32_PASS values=360 traps=16 static_denials=8');
});
