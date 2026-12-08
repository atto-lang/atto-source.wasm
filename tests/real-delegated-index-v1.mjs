// Mandatory real compiler lane. No skip/fallback; caller must supply public exact build.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {compileOresToWasm} from '../scripts/compile-ores.mjs';
const compiler=resolve(process.argv[2]||'missing-compiler');
const sha=b=>createHash('sha256').update(b).digest('hex');
const compilerSha256=sha(await readFile(compiler));
const d=await mkdtemp(join(tmpdir(),'wasm-delegated-index-'));
try{
  const source=join(d,'main.atto');
  const fixtures=[
    ['fnc main(): int { return 42; }\n',42n],
    ['fnc increment(int x): int { return x + 1; }\nfnc main(): int { return increment(41); }\n',42n],
    ['fnc choose(int a,int b): int { return a-b; }\nfnc main(): int { return choose(42,21); }\n',21n]
  ];
  let cases=0;
  for(const [text,value] of fixtures){
    await writeFile(source,text);
    const plain=join(d,'plain-'+cases+'.wasm'),indexed=join(d,'indexed-'+cases+'.wasm');
    const opts={compiler,compilerSha256,source,clang:process.env.CLANG||'clang'};
    const a=await compileOresToWasm({...opts,output:plain});
    const unit='logical/日本😀/'+cases;
    const b=await compileOresToWasm({...opts,output:indexed,indexUnit:unit});
    const ab=await readFile(plain),bb=await readFile(indexed);
    assert.deepEqual(ab,bb);
    assert.equal(a.wasmSha256,b.wasmSha256);
    const direct=spawnSync(compiler,['--index-facts-v1',source,unit],{timeout:30000,maxBuffer:4*1024*1024});
    assert.equal(direct.status,0,String(direct.stderr));
    assert.equal(b.delegatedIndex.jsonl,direct.stdout.toString('utf8'));
    assert.equal(b.delegatedIndex.sourceSha256,sha(text));
    assert.equal(b.delegatedIndex.compilerSha256,compilerSha256);
    assert.equal(b.delegatedIndex.wasmSha256,sha(bb));
    assert.equal(b.delegatedIndex.factsSha256,sha(direct.stdout));
    for(const bytes of [ab,bb]){
      const {instance}=await WebAssembly.instantiate(bytes);
      assert.equal(instance.exports.main(),value);
    }
    cases++;
  }
  await writeFile(source,'fnc main(): int { return missing; }');
  const output=join(d,'denied.wasm');
  await assert.rejects(compileOresToWasm({compiler,compilerSha256,source,output,indexUnit:'logical'}),/delegated LLVM index execution failed/);
  await assert.rejects(readFile(output),{code:'ENOENT'});
  console.log('WASM_DELEGATED_INDEX_PASS cases='+cases+' guest_calls='+2*cases+' native_rejection=1 artifact_byte_equivalence='+cases);
}finally{await rm(d,{recursive:true,force:true})}
