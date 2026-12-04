import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {compileOresToWasm} from '../scripts/compile-ores.mjs';
import {validateDelegatedIndexCfg} from '../scripts/delegated-index-v1.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const compiler=resolve(process.argv[2]||'missing-compiler');
const compilerSha256=sha(await readFile(compiler));
const d=await mkdtemp(join(tmpdir(),'wasm-delegated-cfg-'));
try{
  const source=join(d,'main.atto'),unit='logical/日本😀';
  let count=0;
  for(const [text,want] of [
    ['fnc main():int{return 42;}\n',42n],
    ['fnc f(int a,int b):int{return a-b;} fnc main():int{return f(50,8);}\n',42n],
    ['fnc f(int a):int{return a+a;} fnc main():int{return f(21);}\n',42n]
  ]){
    await writeFile(source,text);
    const opts={compiler,compilerSha256,source,clang:process.env.CLANG||'clang'};
    const plain=join(d,'plain.wasm'),indexed=join(d,'indexed.wasm');
    await compileOresToWasm({...opts,output:plain});
    const record=await compileOresToWasm({...opts,output:indexed,indexUnit:unit,cfgUnit:unit});
    const bytes=await readFile(indexed);
    assert.deepEqual(bytes,await readFile(plain));
    const direct=spawnSync(compiler,['--index-cfg-v1',source,unit],{timeout:30000,maxBuffer:1048576});
    assert.equal(direct.status,0,String(direct.stderr));
    const e=record.delegatedCfg;
    assert.equal(e.json,direct.stdout.toString('utf8'));
    assert.equal(e.cfgSha256,sha(direct.stdout));
    assert.equal(e.sourceSha256,sha(text));
    assert.equal(e.compilerSha256,compilerSha256);
    assert.equal(e.wasmSha256,sha(bytes));
    assert.equal(record.delegatedIndex.unit,unit);
    const {instance}=await WebAssembly.instantiate(bytes);
    assert.equal(instance.exports.main(),want);
    const cfg=JSON.parse(e.json);
    for(const changed of [{...cfg,producer:'atto-source.wasm'},{...cfg,unit:'other'},
        {...cfg,source_sha256:'0'.repeat(64)},{...cfg,functions:[]},{...cfg,scope:'full'}])
      assert.throws(()=>validateDelegatedIndexCfg(Buffer.from(JSON.stringify(changed)+'\n'),unit,sha(text)));
    count++;
  }
  await assert.rejects(compileOresToWasm({indexUnit:'a',cfgUnit:'b'}),/logical unit must match/);
  await assert.rejects(compileOresToWasm({cfgUnit:'a'}),/exact compiler SHA-256 pin/);
  await writeFile(source,'fnc main():int{return missing;}');
  const denied=join(d,'denied.wasm');
  await assert.rejects(compileOresToWasm({compiler,compilerSha256,source,output:denied,cfgUnit:unit}),/delegated LLVM CFG execution failed/);
  await assert.rejects(readFile(denied),{code:'ENOENT'});
  console.log('WASM_DELEGATED_CFG_PASS cases='+count+' native_receipt_pairs='+count+' guest_calls='+count+' negative_controls=18');
}finally{await rm(d,{recursive:true,force:true})}
