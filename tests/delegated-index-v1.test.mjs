import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateDelegatedIndexFacts,validateIndexUnit} from '../scripts/delegated-index-v1.mjs';
import {compileOresToWasm} from '../scripts/compile-ores.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const unit='logical/日本😀',source='fnc main(): int { return 42; }\n',hash=sha(source);
const header={kind:'unit',schema:'atto-index-facts-v1',compiler:'atto-source.llvm',
  compiler_version:'test-only',unit,source_sha256:hash,outcome:'accepted',diagnostic:null};
const fn={kind:'function',id:'main/0',coverage:'partial'};
const wire=(...rows)=>Buffer.from(rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
test('preserves exact delegated transport, never relabels it as an independent producer',()=>{
  const bytes=wire(header,fn);
  const receipt=validateDelegatedIndexFacts(bytes,unit,hash);
  assert.equal(receipt.producer,'atto-source.llvm');
  assert.equal(receipt.executionBackend,'atto-source.wasm');
  assert.equal(receipt.scope,'delegated-partial-facts');
  assert.equal(receipt.factsSha256,sha(bytes));
  assert.equal(receipt.jsonl,bytes.toString('utf8'));
});
test('reject wrong identities, partial transport, malformed encodings and overclaim',()=>{
  for(const bytes of [wire({...header,compiler:'atto-source.wasm'},fn),
    wire({...header,unit:'other'},fn),wire({...header,source_sha256:'0'.repeat(64)},fn),
    wire({...header,outcome:'rejected'},fn),wire(header,{...fn,coverage:'full'}),
    wire(header),wire(header,header,fn),wire(header,null),wire(header,fn).subarray(0,-1),
    Buffer.concat([wire(header,fn).subarray(0,-1),Buffer.from([255,10])]),
    Buffer.alloc(4*1024*1024+1,10)])
    assert.throws(()=>validateDelegatedIndexFacts(bytes,unit,hash));
  for(const u of ['','/a','a/','a//b','a/./b','a/../b','a:b','a\\b','a\u0085b','a\uD800b'])
    assert.throws(()=>validateIndexUnit(u));
  for(const u of ['logical','main.ores','src/日本😀','src/é','src/e\u0301','x'.repeat(4096)])
    validateIndexUnit(u);
});
test('index opt-in requires pin before filesystem access',async()=>{
  await assert.rejects(compileOresToWasm({indexUnit:'logical'}),/exact compiler SHA-256 pin/);
});
