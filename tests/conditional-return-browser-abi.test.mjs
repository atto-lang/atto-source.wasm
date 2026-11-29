import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';

const pin=Object.freeze({
  rustHead:'ef705cf191245387647b7f49bb37e3b4ec4ee632',
  rustTree:'d5c0e130d28d564a428893248481c890acb2bb8e',
  specHead:'903378347baffbd0e259d9b50b9906607699b707',
  specTree:'68a9882ef8c7cc6ec034999b2719fd47ad6036ac'
});
const required=process.env.ATTO_CONDITIONAL_BROWSER_REQUIRED;
if(required!==undefined&&required!=='0'&&required!=='1')throw Error('invalid required mode');
const hash=b=>createHash('sha256').update(b).digest('hex');
test('conditional return browser ABI uses exact pinned compiler and shared fixtures',
  {skip:required!=='1'},async()=>{
  assert.equal(process.env.ATTO_BROWSER_SOURCE_SHA,pin.rustHead);
  assert.equal(process.env.ATTO_BROWSER_SOURCE_TREE,pin.rustTree);
  assert.equal(process.env.ATTO_CONDITIONAL_SPEC_SHA,pin.specHead);
  assert.equal(process.env.ATTO_CONDITIONAL_SPEC_TREE,pin.specTree);
  assert.match(process.env.ATTO_BROWSER_COMPILER_SHA256??'',/^[a-f0-9]{64}$/);
  assert.match(process.env.ATTO_CONDITIONAL_CORPUS_SHA256??'',/^[a-f0-9]{64}$/);
  const bytes=await readFile(process.env.ATTO_BROWSER_COMPILER);
  const corpus=await readFile(process.env.ATTO_CONDITIONAL_CORPUS);
  assert.equal(hash(bytes),process.env.ATTO_BROWSER_COMPILER_SHA256);
  assert.equal(hash(corpus),process.env.ATTO_CONDITIONAL_CORPUS_SHA256);
  await verifyCompilerBytes(bytes,process.env.ATTO_BROWSER_COMPILER_SHA256,bytes.length);
  const {cases}=JSON.parse(corpus);
  assert.equal(cases.length,20);
  assert.equal(new Set(cases.map(c=>c.id)).size,20);
  const compiler=await createCompiler(bytes);
  let executed=0,rejected=0;
  for(const c of cases){
    const result=compiler.compile(c.source);
    if(c.expect==='reject'){
      assert.equal(result.ok,false,c.id);
      assert.equal('wasm' in result,false,c.id);
      assert.match(result.diagnostics[0].message,/E_[A-Z_]+/,c.id);
      rejected++;
    }else{
      assert.equal(c.expect,'accept');
      assert.equal(result.ok,true,c.id+' '+JSON.stringify(result.diagnostics));
      const repeat=compiler.compile(c.source);
      assert.equal(repeat.ok,true,c.id);
      assert.deepEqual(repeat.wasm,result.wasm,c.id+' deterministic codegen');
      const mod=new WebAssembly.Module(result.wasm);
      assert.deepEqual(WebAssembly.Module.imports(mod),[],c.id);
      const instance=new WebAssembly.Instance(mod,{});
      assert.equal(instance.exports.main(),BigInt(c.expectedReturn),c.id);
      if(instance.exports.panic_code)assert.equal(instance.exports.panic_code.value,0,c.id);
      executed++;
    }
  }
  assert.equal(executed,10);
  assert.equal(rejected,10);
  console.log('BROWSER_COMPILER_EXECUTED=10 DIAGNOSTIC_REJECTIONS=10');
});
