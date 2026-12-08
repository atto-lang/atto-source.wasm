// Actual LLVM-to-Wasm bridge qualification, never host-only guest credit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {compileOresToWasm, readBoundedRegularFile} from '../scripts/compile-ores.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const vectors=await readFile(new URL('fixtures/perf-policy-v1/vectors.tsv',import.meta.url));
const policy=await readFile(new URL('../core/perf_policy.atto',import.meta.url));
const groups={sample:['perf_should_sample',2,true],probe:['perf_valid_probe',1,true],
  duration:['perf_duration_ns',2,false],admit:['perf_can_record',3,true],drop:['perf_next_dropped',1,false]};
const rows=vectors.toString('utf8').trimEnd().split('\n').filter(x=>!x.startsWith('#')).map(x=>x.split('|'));
const MIN='-9223372036854775808';
function literal(s){
  if(s==='true'||s==='false')return s;
  assert.match(s,/^-?(0|[1-9][0-9]*)$/);
  const n=BigInt(s);assert.ok(n>=-(1n<<63n)&&n<(1n<<63n));
  return s===MIN?'(-9223372036854775807 - 1)':s;
}
function guest(row){
  const [op,args,want]=row;
  const [name,n,boolean]=groups[op];
  const inputs=args.split(',').map(literal);assert.equal(inputs.length,n);
  const source=policy.toString('utf8');
  const start=source.indexOf('pub fnc '+name+'(');assert.ok(start>=0);
  const end=source.indexOf('\n  }',start);assert.ok(end>start);
  const call=name+'('+inputs.join(', ')+')';
  const expected=literal(want);
  if(boolean)assert.match(expected,/^(true|false)$/);
  const cond=boolean?(expected==='true'?call:'!('+call+')'):'('+call+') eq '+expected;
  return Buffer.from(source.slice(start,end+4)+'\npub fnc main(): int { if '+cond+' then return 42; fi return 1; }\n');
}
test('canonical perf corpus identity and unique executable source generation',()=>{
  assert.equal(blob(vectors),'e9d2de3d6cd75bd3ead08c4b3e29c99b0bcc34b7');
  assert.equal(rows.length,53);
  assert.equal(new Set(rows.map(r=>r[0]+'|'+r[1])).size,53);
  for(const row of rows){
    assert.equal(row.length,3);assert.ok(Object.hasOwn(groups,row[0]));
    assert.match(guest(row).toString(),/pub fnc main\(\): int/);
  }
});
test('all 53 actual compiled Wasm policy guests', {timeout:600000}, async t=>{
  const compiler=process.env.ORESLANG_LLVM_COMPILER;
  const digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
  const required=process.env.ORESLANG_REQUIRE_REAL_COMPILER==='1';
  if(!compiler&&!digest&&!required){t.skip('no pinned LLVM compiler; no guest evidence');return;}
  assert.ok(compiler&&digest,'required compiler path and digest');
  assert.match(digest,/^[a-f0-9]{64}$/);
  const snapshot=(await readBoundedRegularFile(resolve(compiler),256*1024*1024,'compiler snapshot unavailable')).bytes;
  assert.equal(hash(snapshot),digest);
  const dir=await mkdtemp(join(tmpdir(),'atto-perf-wasm-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const exact=join(dir,'compiler-exact');
  await writeFile(exact,snapshot,{flag:'wx',mode:0o500});
  for(const [i,row] of rows.entries()){
    await t.test(row.join('|'),async()=>{
      const input=join(dir,'case-'+i+'.atto'),output=join(dir,'case-'+i+'.wasm');
      const bytes=guest(row);
      await writeFile(input,bytes,{flag:'wx',mode:0o400});
      const r=await compileOresToWasm({compiler:exact,compilerSha256:digest,source:input,output,operatorProfile:'canonical-i64-v5'});
      assert.equal(r.compilerSha256,digest);
      assert.equal(r.sourceSha256,hash(bytes));
      const wasm=await readFile(output);
      assert.equal(r.wasmSha256,hash(wasm));
      const module=await WebAssembly.compile(wasm);
      assert.deepEqual(WebAssembly.Module.imports(module),[]);
      const instance=await WebAssembly.instantiate(module,{});
      assert.equal(instance.exports.main(),42n);
      console.log(JSON.stringify({case:i,source:r.sourceSha256,wasm:r.wasmSha256,compiler:digest}));
    });
  }
});
