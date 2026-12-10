import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {checkDelegatedPortableDiagnostics as check} from '../scripts/compile-ores.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const compiler=process.env.ATTO_LLVM_COMPILER;
const compilerSha256=process.env.ATTO_LLVM_COMPILER_SHA256;
test('actual pinned LLVM transport preserves shared source rejection and channels',async t=>{
  assert.ok(compiler&&compilerSha256,'actual LLVM compiler and digest are required for this test');
  const root=await mkdtemp(join(tmpdir(),'atto-wasm-diag-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const pair=[
    ['valid.atto','pub fnc main(): int {\n  return 42;\n}\n','91461e385533781a5fc596f5c6f75e963ff14a5d',0],
    ['unresolved.atto','pub fnc main(): int {\n  return nonexistent_symbol;\n}\n','e65dd35a794dad4d27f853f4231ba9f7e76b0ece',1],
    ['unicode.atto','// é 😀 nonexistent_symbol\r\npub fnc main(): int { return nonexistent_symbol; }',null,1],
    ['unsupported.atto','pub fnc main(): int { return nonexistent_symbol+1; }',null,2]
  ];
  for(const [file,text,blob,status] of pair){
    const bytes=Buffer.from(text),source=join(root,file);
    if(blob)assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),blob);
    await writeFile(source,bytes);
    const before=(await readdir(root)).sort();
    const r=await check({compiler,source,compilerSha256});
    assert.equal(r.exitCode,status);
    assert.equal(r.producer,'atto-source.llvm');assert.equal(r.executionBackend,'atto-source.wasm');
    assert.equal(r.qualified,false);assert.equal(r.sourceSha256,digest(bytes));assert.equal(r.compilerSha256,compilerSha256);
    if(status===0)assert.equal(r.stderrBytes.length,0);
    else {
      assert.equal(r.stderrBytes.toString().split('\n').length,2);
      const record=JSON.parse(r.stderrBytes);
      if(status===1){
        const startByte=bytes.lastIndexOf(Buffer.from('nonexistent_symbol'));
        assert.deepEqual(record,{schemaVersion:1,code:'ATTO-E-NAME-UNRESOLVED',severity:'error',phase:'resolve',message:"Cannot resolve name 'nonexistent_symbol'.",subject:'nonexistent_symbol',primary:{file,startByte,endByte:startByte+18},related:[],fixes:[]});
      }else assert.equal(record.code,'ATTO-E-CAPABILITY-UNSUPPORTED');
    }
    assert.deepEqual(await readFile(source),bytes);
    assert.deepEqual((await readdir(root)).sort(),before);
    await assert.rejects(check({compiler,source,compilerSha256:'0'.repeat(64)}),/digest mismatch/);
  }
});
