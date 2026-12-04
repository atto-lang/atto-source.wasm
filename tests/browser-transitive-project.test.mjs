// Actual opt-in Rust compiler transitive direct-function project ABI.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const required=process.env.ATTO_TRANSITIVE_PROJECT_REQUIRED==='1';
test('transitive host profile executes diamond and preserves original diagnostic file identity',{skip:!required},async()=>{
  const path=process.env.ATTO_BROWSER_COMPILER,digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
  assert.ok(path);assert.match(digest??'',/^[a-f0-9]{64}$/);
  const bytes=await readFile(path);await verifyCompilerBytes(bytes,digest,bytes.length);
  const module=new WebAssembly.Module(bytes);assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const c=await createCompiler(bytes);
  const project=[
    ['main.atto',"import a from './a.atto'; import b from './b.atto'; pub fnc main(): int { return a()+b(); }"],
    ['a.atto',"import value from './shared.atto'; pub fnc a(): int { return value(); }"],
    ['b.atto',"import * as common from './shared.atto'; pub fnc b(): int { return common.value(); }"],
    ['shared.atto',"pub fnc value(): int { return 21; }"]
  ];
  function* permutations(xs){
    if(!xs.length){yield [];return;}
    for(let i=0;i<xs.length;i++)for(const rest of permutations(xs.filter((_,j)=>j!==i)))yield [xs[i],...rest];
  }
  let positives=0,denials=0,permutationsChecked=0;
  function good(files,entry=0,profile='transitive'){
    const r=c.compileProject(files,entry,profile);
    assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
    const m=new WebAssembly.Module(r.wasm);assert.deepEqual(WebAssembly.Module.imports(m),[]);
    assert.equal(new WebAssembly.Instance(m,{}).exports.main(),42n);
    positives++;return r.wasm;
  }
  const expected=good(project);
  for(const ordered of permutations(project)){
    assert.deepEqual(good(ordered,ordered.findIndex(([p])=>p==='main.atto')),expected);
    permutationsChecked++;
  }
  const badProjects=[
    [project.slice(0,3),1],
    [[project[0],['a.atto',"import main from './main.atto'; pub fnc a(): int { return main(); }"],project[2],project[3]],1],
    [[project[0],project[1],project[2],['shared.atto',"pub fnc value(): int { return true; }"]],3],
    [[['main.atto',"import * as shared from './shared.atto'; pub fnc main(): int { return 42; }"],project[3]],0]
  ];
  for(const [files,index] of badProjects){
    const r=c.compileProject(files,0,'transitive');assert.equal(r.ok,false);
    assert.equal('wasm' in r,false);assert.equal(r.diagnostics[0].fileIndex,index);
    denials++;assert.deepEqual(good(project),expected);
  }
  // Reorder negative records as well: original file identity must follow
  // the supplied ordinal, not a canonical traversal index.
  for(const [files,index] of badProjects){
    const reversed=files.slice().reverse();
    const r=c.compileProject(reversed,reversed.findIndex(([p])=>p==='main.atto'),'transitive');
    assert.equal(r.ok,false);assert.equal('wasm' in r,false);
    assert.equal(r.diagnostics[0].fileIndex,files.length-1-index);
    denials++;assert.deepEqual(good(project),expected);
  }
  const direct=[['main.atto',"import * as math from './math.atto'; pub fnc main(): int { return math.double(21); }"],['math.atto','pub fnc double(int x): int { return x+x; }']];
  good(direct,0,'direct');
  const defaultResult=c.compileProject(direct);assert.equal(defaultResult.ok,true,JSON.stringify(defaultResult.diagnostics));
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(defaultResult.wasm),{}).exports.main(),42n);
  positives++;
  assert.throws(()=>c.compileProject(direct,0,'unknown'),/unsupported project compilation profile/);
  assert.deepEqual([positives,denials,permutationsChecked],[35,8,24]);
  console.log(JSON.stringify({status:'PASS',positives,denials,permutations:permutationsChecked,
    diagnostic_file_controls:8,compiler_sha256:digest,scope:'TRANSITIVE_DIRECT_FUNCTION_ONLY',replay_guest_executed:0}));
});
