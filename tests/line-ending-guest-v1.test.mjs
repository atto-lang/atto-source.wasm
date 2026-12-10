import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
import {runCanonicalGuest} from '../src/browser-tenant-runtime.mjs';

test('shared corpus through receipted browser compiler Wasm and ESM targets',async t=>{
  const corpusBytes=await readFile(new URL('../contracts/conformance/line-ending-guest-v1.json',import.meta.url));
  assert.equal(createHash('sha1').update('blob '+corpusBytes.length+'\0').update(corpusBytes).digest('hex'),'8502f060767c510d3552545a8110489fc63c76dc');
  const corpus=JSON.parse(corpusBytes);
  assert.equal(corpus.schema,'atto-line-ending-guest-v1');
  assert.equal(corpus.status,'TEST_PLAN_NOT_EXECUTED');
  assert.equal(corpus.cases.length,12);
  assert.equal(new Set(corpus.cases.map(c=>c.id)).size,12);
  const bytes=await readFile(new URL('../test-support/canonical-compiler.wasm',import.meta.url));
  const receipt=JSON.parse(await readFile(new URL('../test-support/canonical-compiler.receipt.json',import.meta.url)));
  assert.equal(receipt.schema,'oreslang.browser.compiler.vendor.v1');
  assert.equal(receipt.compiler_abi,2);
  assert.match(receipt.source_head,/^[a-f0-9]{40}$/);
  assert.match(receipt.source_tree,/^[a-f0-9]{40}$/);
  assert.match(receipt.compiler_sha256,/^[a-f0-9]{64}$/);
  await verifyCompilerBytes(bytes,receipt.compiler_sha256,receipt.compiler_bytes);
  const compiler=await createCompiler(bytes);
  let positive=0,negative=0;
  for(const c of corpus.cases){
    assert.match(c.id,/^[a-z-]+$/);
    assert.match(c.sourceHex,/^(?:[0-7][0-9a-f])+$/);
    const source=Buffer.from(c.sourceHex,'hex').toString('ascii');
    for(const target of ['wasm','javascript']){
      await t.test(target+'/'+c.id,async()=>{
        const r=compiler.compile(source,target);
        if(c.expected.kind==='return'){
          assert.equal(c.expected.value,42,c.id);
          assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
          const guest=target==='wasm'
            ? {actorNames:[],instantiate:atto=>new WebAssembly.Instance(new WebAssembly.Module(r.wasm),{atto})}
            : await import('data:text/javascript,'+encodeURIComponent(r.esm));
          const observed=runCanonicalGuest(guest);
          assert.equal(observed.ok,true,observed.message);
          assert.equal(observed.value,'42',c.id);
          assert.equal(observed.stdout,'',c.id);
          assert.equal(observed.actors,0,c.id);
          positive++;
        }else{
          assert.deepEqual(c.expected,{kind:'reject',phase:'compile'});
          assert.equal(r.ok,false,c.id);
          assert.equal('wasm' in r,false,c.id);
          assert.equal('esm' in r,false,c.id);
          assert.equal(r.diagnostics.length,1,c.id);
          assert.match(r.diagnostics[0].message,/unterminated (?:block )?comment|E_COMMENT/i,c.id);
          negative++;
        }
      });
    }
  }
  assert.equal(positive,18);
  assert.equal(negative,6);
  console.log(JSON.stringify({positive,negative,producerHead:receipt.source_head,compilerSha256:receipt.compiler_sha256}));
});
