// Actual Rust browser compiler ATP1 ABI, not an independent frontend.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const required=process.env.ATTO_DIRECT_PROJECT_REQUIRED==='1';
test('bounded direct-import host bridge executes real project guests',{skip:!required},async()=>{
  const path=process.env.ATTO_BROWSER_COMPILER,digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
  assert.ok(path);assert.match(digest??'',/^[a-f0-9]{64}$/);
  const bytes=await readFile(path);
  await verifyCompilerBytes(bytes,digest,bytes.length);
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes)),[]);
  const c=await createCompiler(bytes);
  const main='use namespace demo; import * as math from "./math.atto"; import * as fee from "./fee.atto"; import * as tax from "./tax.atto"; import * as discount from "./discount.atto"; pub fnc main(): int { return math.double(20)+fee.amount()+tax.amount()-discount.amount(); }';
  const files=[['main.atto',main],['math.atto','use namespace math; fnc twice(int x): int { return x+x; } pub fnc double(int x): int { return twice(x); }'],['fee.atto','use namespace fee; pub fnc amount(): int { return 3; }'],['tax.atto','use namespace tax; pub fnc amount(): int { return 1; }'],['discount.atto','use namespace discount; pub fnc amount(): int { return 2; }']];
  let positives=0,denials=0;
  function good(f,e=0){
    const r=c.compileProject(f,e);assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
    const m=new WebAssembly.Module(r.wasm);assert.deepEqual(WebAssembly.Module.imports(m),[]);
    assert.equal(new WebAssembly.Instance(m,{}).exports.main(),42n);
    positives++;return r.wasm;
  }
  const expected=good(files);
  assert.deepEqual(good(files),expected);
  // Exhaust every ordering of the same five logical records, including
  // every possible entry index. The compiler must preserve exact output.
  function* permutations(xs) {
    if(xs.length===0){yield [];return;}
    for(let i=0;i<xs.length;i++)
      for(const rest of permutations(xs.filter((_,j)=>j!==i)))yield [xs[i],...rest];
  }
  let permutationsChecked=0;
  for(const ordered of permutations(files)){
    assert.deepEqual(good(ordered,ordered.findIndex(([name])=>name==='main.atto')),expected);
    permutationsChecked++;
  }
  assert.equal(permutationsChecked,120);
  // Same relative imports within a nested logical directory.
  good(files.map(([name,source])=>['pkg/'+name,source]));
  // Maximum record count with unused supplied units; no ambient lookup.
  const extras=Array.from({length:11},(_,i)=>['unused'+i+'.atto','']);
  assert.deepEqual(good([...files,...extras]),expected);
  for(const [f,e] of [[files.slice(0,4),0],[[...files,['main.atto',main]].flat(),0],
      [[...files,files[0]],0],[[],0],[files,5],[[['../main.atto',main]],0],
      [[['main.atto','\ud800']],0],[[['main.atto','x'.repeat(65536)]],0],
      [[['main.atto',main],['.atto','']],0],
      [Array.from({length:17},(_,i)=>['x'+i+'.atto','']),0]]){
    const r=c.compileProject(f,e);
    assert.equal(r.ok,false);assert.equal('wasm' in r,false);assert.ok(r.diagnostics.length);
    denials++;assert.deepEqual(good(files),expected);
  }
  // Bounded own-data reads: custom array iterators and accessors must not run.
  const custom=files.slice();custom[Symbol.iterator]=()=>{throw Error('iterator invoked');};
  const pair=files[0].slice();pair[Symbol.iterator]=()=>{throw Error('pair iterator invoked');};
  custom[0]=pair;assert.deepEqual(good(custom),expected);
  let reads=0;
  const sparse=files.slice();delete sparse[0];
  const accessor=files.slice();Object.defineProperty(accessor,'0',{get(){reads++;return files[0];}});
  const pairAccessor=files[0].slice();Object.defineProperty(pairAccessor,'1',{get(){reads++;return main;}});
  for(const bad of [sparse,accessor,[pairAccessor,...files.slice(1)]]){
    const r=c.compileProject(bad);assert.equal(r.ok,false);assert.equal('wasm' in r,false);
    denials++;assert.deepEqual(good(files),expected);
  }
  assert.equal(reads,0);
  assert.deepEqual([positives,denials],[138,13]);
  console.log(JSON.stringify({status:'PASS',positives,denials,files:5,permutations:permutationsChecked,max_files:16,compiler_sha256:digest,
    scope:'DIRECT_IMPORT_ONLY',transitive_graph:'NOT_QUALIFIED',replay_guest_executed:0}));
});
