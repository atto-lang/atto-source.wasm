import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';

// Delegated target proof through the Wasm repository's real browser compiler ABI.
// Does not claim an independent Wasm frontend or a refreshed vendored artifact.
const compilerHead='caf39d81d4a920c396e3f269b83f2e643875fbc1';
const compilerTree='9c0ebf15eb0c7b8b19a0a4bc3b44a2e849ec9755';
const required=process.env.ATTO_DELEGATION_BROWSER_REQUIRED==='1';
function exact(root,head,tree){
  assert.ok(root&&isAbsolute(root),'absolute authorized checkout required');
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:10000}).trim();
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('rev-parse','HEAD^{tree}'),tree);
  assert.equal(git('status','--porcelain','--untracked-files=no'),'');
}
function observe(target,result,expected,name){
  let printed='';
  const observer={print_i64:n=>printed+=String(n),print_bool:n=>printed+=String(n),print_newline:()=>printed+='\n'};
  if(target==='wasm'){
    assert.ok(result.wasm instanceof Uint8Array);
    const mod=new WebAssembly.Module(result.wasm);
    for(const row of WebAssembly.Module.imports(mod)){
      assert.equal(row.module,'atto');
      assert.equal(row.kind,'function');
      assert.ok(Object.hasOwn(observer,row.name),row.name);
    }
    return check(new WebAssembly.Instance(mod,{atto:observer}));
  }
  assert.equal(typeof result.esm,'string');
  return import('data:text/javascript;base64,'+Buffer.from(result.esm,'utf8').toString('base64'))
    .then(module=>check(module.instantiate(observer)));
  function check(guest){
    if(expected==='overflow'){
      assert.throws(()=>guest.exports.main(),target==='wasm'?WebAssembly.RuntimeError:/E_PANIC:1/,name);
      assert.equal(guest.exports.panic_code.value,1,name);
    }else{
      assert.equal(guest.exports.main(),BigInt(expected),name);
      assert.equal(guest.exports.panic_code.value,0,name);
    }
    assert.equal(printed,'',name);
  }
}
const owner=ctors=>'define struct DelegateCell { int x; } with { '+ctors+' mtd read():int { return self.x; } }';
const source=(ctors,args='',explicit=true)=>owner(ctors)+'\npub fnc main():int { let p = '+(explicit?'make ':'')+'DelegateCell('+args+'); return p.read(); }';
const terminal='constructor(int n){self.x=n;}';
const signature=i=>Array.from({length:6},(_,j)=>(i&(1<<j)?'bool':'int')+' p'+j).join(',');
const argumentsFor=i=>Array.from({length:6},(_,j)=>i&(1<<j)?'true':'42').join(',');
const family=Array.from({length:64},(_,i)=>'constructor('+signature(i)+'){'+(i===0?'self.x=p0;':'constructor('+argumentsFor(i-1)+');')+'}').join(' ');
const positives=[
 ['forward',source('constructor(){constructor(42);} '+terminal)],
 ['backward',source(terminal+' constructor(){constructor(42);}','',false)],
 ['chain',source('constructor(){constructor(true,42);} constructor(bool b,int n){constructor(n);} '+terminal)],
 ['exact-type',source('constructor(){constructor(42);} constructor(bool b){self.x=0;} '+terminal)],
 ['swap',source('constructor(bool b,int a,int c){constructor(c,a);} constructor(int a,int c){self.x=a-c;}','true,1,43')],
 ['repeat',source('constructor(bool b,int a){constructor(a,a);} constructor(int a,int c){self.x=a+c;}','true,21',false)],
 ['direct-terminal',source('constructor(){constructor(42);} '+terminal,'42')],
 ['rank63',source(family,argumentsFor(63))],
];
const negatives=[
 ['unused-cycle',source('constructor(){constructor(42);} '+terminal+' constructor(bool b){constructor(b);}'),/E_STRUCT_INIT/],
 ['self-cycle',source('constructor(){constructor();}'),/E_STRUCT_INIT/],
 ['indirect-cycle',source('constructor(){constructor(1);} constructor(int n){constructor();}'),/E_STRUCT_INIT/],
 ['unresolved',source('constructor(){constructor(true);} '+terminal),/E_STRUCT_INIT/],
 ['self-read',source('constructor(){constructor(self.x);} '+terminal),/E_STRUCT_INIT/],
 ['computed',source('constructor(){constructor(40+2);} '+terminal),/E_STRUCT_INIT/],
 ['extra-body',source('constructor(){constructor(1);self.x=2;} '+terminal),/E_SYNTAX/],
 ['uninitialized',source('constructor(){constructor(1);} constructor(int n){}'),/E_STRUCT_INIT/],
 ['family65',source(family+' constructor(){constructor('+argumentsFor(63)+');}'),/E_SOURCE_LIMIT/],
 ['unused-uninitialized',source('constructor(){constructor(42);} '+terminal+' constructor(bool b){}'),/E_STRUCT_INIT/],
 ['unused-unresolved',source('constructor(){constructor(42);} '+terminal+' constructor(bool b){constructor(b,b);}'),/E_STRUCT_INIT/],
];
test('rank-certified delegation through actual Wasm-hosted compiler ABI',{skip:!required},async()=>{
 exact(process.env.ATTO_BROWSER_SOURCE_ROOT,compilerHead,compilerTree);
 const file=process.env.ATTO_BROWSER_COMPILER,digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
 assert.ok(file&&isAbsolute(file));assert.match(digest??'',/^[a-f0-9]{64}$/);
 const bytes=await readFile(file);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
 await verifyCompilerBytes(bytes,digest,bytes.length);
 for(const target of ['wasm','javascript']){
   const compiler=await createCompiler(bytes);
   let positive=0,reject=0,recovery=0;
   for(const [name,src] of positives){
     const result=compiler.compile(src,target);
     assert.equal(result.ok,true,name+': '+JSON.stringify(result.diagnostics));
     await observe(target,result,'42',name);
     const repeat=compiler.compile(src,target);
     assert.equal(repeat.ok,true,name);
     if(target==='wasm')assert.deepEqual(repeat.wasm,result.wasm,name+' reproducible Wasm');
     else assert.equal(repeat.esm,result.esm,name+' reproducible ESM');
     positive++;
   }
   for(const [name,src,code] of negatives){
     const result=compiler.compile(src,target);
     assert.equal(result.ok,false,name);
     assert.ok(result.diagnostics.length,name);
     assert.match(result.diagnostics[0].message,code,name);
     assert.equal('wasm' in result,false,name);assert.equal('esm' in result,false,name);
     reject++;
     const next=compiler.compile(positives[0][1],target);
     assert.equal(next.ok,true,name+' recovery');
     await observe(target,next,'42',name+' recovery');
     recovery++;
   }
   assert.deepEqual({positive,reject,recovery},{positive:8,reject:11,recovery:11});
   console.log('BROWSER_DELEGATION_RECEIPT',JSON.stringify({target,positive,reject,recovery,compilerHead,compilerTree,digest}));
 }
});
