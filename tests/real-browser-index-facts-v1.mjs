// Mandatory exact real Rust-hosted browser compiler and native attoc.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createCompiler} from '../src/canonical-browser-compiler.mjs';
const [wasm,native]=process.argv.slice(2);
assert.ok(wasm&&native,'real compiler Wasm and native attoc are required');
const compiler=await createCompiler(readFileSync(wasm));
const sha=b=>createHash('sha256').update(b).digest('hex');
const d=mkdtempSync(join(tmpdir(),'atto-wasm-browser-index-'));
try{
  const fixtures=[
    ['fnc main():int{return 42;}',42n],
    ['fnc increment(int x):int{return x+1;}\nfnc main():int{return increment(41);}',42n],
    ['fnc choose(int a,int b):int{return a-b;}\nfnc main():int{return choose(42,21);}',21n]
  ];
  let cases=0,negative=0;
  for(const [source,want] of fixtures){
    const unit='logical/日本😀/'+cases;
    const path=join(d,'source.atto'),out=join(d,'facts.jsonl');
    writeFileSync(path,source);
    const direct=spawnSync(resolve(native),['--check',path,'--index',out,'--index-unit',unit],{encoding:'utf8',timeout:30000});
    assert.equal(direct.status,0,direct.stderr);
    const plain=compiler.compile(source);assert.ok(plain.ok);
    // Begin a second call before the first hash resolves; receipt bytes must
    // be snapshotted, never borrowed from the shared ABI memory.
    const pending=compiler.indexFacts(source,unit);
    const again=compiler.compile(source);assert.ok(again.ok);
    assert.deepEqual(plain.wasm,again.wasm);
    const facts=await pending;
    assert.ok(facts.ok,JSON.stringify(facts));
    assert.equal(facts.jsonl,readFileSync(out,'utf8'));
    assert.equal(facts.producer,'atto-source.rs');
    assert.equal(facts.sourceSha256,sha(source));
    assert.equal(facts.factsSha256,sha(facts.jsonl));
    const {instance}=await WebAssembly.instantiate(again.wasm);
    assert.equal(instance.exports.main(),want);
    for(const [badSource,badUnit] of [[source,'../bad'],[source,'a\uD800b'],
      [source,'é'.repeat(65536)],[source+'\uD800',unit],['fnc main():int{return missing;}',unit]]){
      const rejected=await compiler.indexFacts(badSource,badUnit);
      assert.equal(rejected.ok,false);assert.equal(rejected.jsonl,undefined);negative++;
    }
    assert.equal((await compiler.indexFacts(source,unit)).jsonl,facts.jsonl);
    cases++;
  }
  console.log('WASM_BROWSER_INDEX_PASS cases='+cases+' native_byte_equivalence='+cases+' ordinary_guest_calls='+cases+' negative_controls='+negative);
}finally{rmSync(d,{recursive:true,force:true});}
