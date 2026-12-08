import test from 'node:test';
import {selectorCases} from './fixtures/conditional-return-selector-corpus.mjs';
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
  for (const [name, expectedBlob] of [
    ['conditional-return-selector-corpus.mjs', 'f65c58970c2e23335c03660e8fe96a0bf2b94b58'],
    ['conditional-return-selector-corpus.test.mjs', 'e297d03f3c71e6ede5f64e1f1d69fe65dcaf1b70'],
  ]) {
    const raw = await readFile(new URL('./fixtures/' + name, import.meta.url));
    const actual = createHash('sha1').update(Buffer.from('blob ' + raw.length + '\0', 'ascii')).update(raw).digest('hex');
    assert.equal(actual, expectedBlob, name);
  }
  const selectors = selectorCases();
  assert.equal(selectors.length,318);
  assert.equal(new Set(selectors.map(c=>c.id)).size,318);
  let positives=0,negatives=0;
  for (const c of selectors) {
    const result=compiler.compile(c.source);
    if(c.expect==='reject'){
      assert.equal(result.ok,false,c.id);
      assert.equal('wasm' in result,false,c.id);
      assert.match(result.diagnostics[0].message,/E_[A-Z_]+/,c.id);
      const recovered=compiler.compile('pub fnc main(): int { return 42; }');
      assert.equal(recovered.ok,true,c.id+' recovery');
      const recoveryModule=new WebAssembly.Module(recovered.wasm);
      assert.deepEqual(WebAssembly.Module.imports(recoveryModule),[],c.id);
      assert.equal(new WebAssembly.Instance(recoveryModule,{}).exports.main(),42n,c.id);
      negatives++;
    }else{
      assert.equal(c.expect,'accept',c.id);
      assert.equal(result.ok,true,c.id+' '+JSON.stringify(result.diagnostics));
      const repeat=compiler.compile(c.source);
      assert.equal(repeat.ok,true,c.id);
      assert.deepEqual(repeat.wasm,result.wasm,c.id+' deterministic codegen');
      const mod=new WebAssembly.Module(result.wasm);
      assert.deepEqual(WebAssembly.Module.imports(mod),[],c.id);
      const instance=new WebAssembly.Instance(mod,{});
      assert.equal(instance.exports.main(),BigInt(c.expectedReturn),c.id);
      if(instance.exports.panic_code)assert.equal(instance.exports.panic_code.value,0,c.id);
      positives++;
    }
  }
  assert.equal(positives,314);
  assert.equal(negatives,4);
  console.log('WASM_SHARED_SELECTOR_PASS accepted=314 rejected=4');
  const settlement=await readFile(new URL('./fixtures/scoped-settlement-truth-table.atto',import.meta.url));
  const settlementBlob=createHash('sha1').update(Buffer.from('blob '+settlement.length+'\0','ascii')).update(settlement).digest('hex');
  assert.equal(settlementBlob,'b0cac57dfd9792659b47748e7d73803f661a2dfb');
  const source=settlement.toString('utf8');
  const compiled=compiler.compile(source);
  assert.equal(compiled.ok,true,JSON.stringify(compiled.diagnostics));
  const repeated=compiler.compile(source);
  assert.equal(repeated.ok,true,JSON.stringify(repeated.diagnostics));
  assert.deepEqual(repeated.wasm,compiled.wasm);
  const settlementModule=new WebAssembly.Module(compiled.wasm);
  assert.deepEqual(WebAssembly.Module.imports(settlementModule),[]);
  const settlementGuest=new WebAssembly.Instance(settlementModule,{});
  assert.equal(settlementGuest.exports.main(),42n);
  if(settlementGuest.exports.panic_code)assert.equal(settlementGuest.exports.panic_code.value,0);
  console.log('WASM_SCOPED_SETTLEMENT_PINNED_RUST_GUEST_PASS cases=32');

});
