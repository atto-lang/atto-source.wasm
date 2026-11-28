import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';

const cases=[
  ['inferred struct',`pub fnc main():int{
  const first=infer struct{x:20};
  const later=infer struct{...first,y:22};
  return later.x+later.y;
}`,42],
  ['readonly record',`pub fnc main():int{
  const original=infer record{x:20,y:1};
  const new_row=infer record{...original,y:23};
  return new_row.x+new_row.y;
}`,43],
  ['override final type',`pub fnc main():int{
  const first=infer struct{x:true,y:42};
  const last=infer struct{...first,x:2};
  return last.x+last.y;
}`,44]
];

// Require genuine guest results for the normalized Record marker, not
// merely successful source preflight or a constant-returning mock compiler.
const markerCases = [
  ['inferred colon', 'const r=(a:40,b:2);return r.a+r.b;',42],
  ['marked colon', 'const r=(:,a:40,b:2);return r.a+r.b;',42],
  ['inferred equals', 'const r=(a=40,b=2);return r.a+r.b;',42],
  ['marked equals', 'const r=(:,a=40,b=2);return r.a+r.b;',42],
  ['capture', 'const a=40;const b=2;const r=(:,a,b);return r.a+r.b;',42],
  ['explicit capture', 'const a=40;const b=2;const r=(:, :a,:b);return r.a+r.b;',42],
  ['nested marker', 'const r=(:,inner:(:,x:45));return r.inner.x;',45],
  ['empty marker', 'const Record<infer R> r=(:);const Record<R> s={};return 46;',46],
  ['canonical slots', 'const r=(:,c:3,a:1,b:2);return r.a+10*r.b+100*r.c;',321],
  ['reordered slots', 'const r=(b=2,c:3,a=1);return r.a+10*r.b+100*r.c;',321],
].map(([name,body,expected])=>[name,'pub fnc main():int{'+body+'}',expected]);
cases.push(...markerCases);

const rejectedCases=[
  ['duplicate explicit field',`pub fnc main():int{
    const row=infer record{x:1,x:2};
    return row.x;
  }`],
  ['scalar spread operand',`pub fnc main():int{
    const row=infer struct{...42,y:2};
    return row.y;
  }`],
  ['missing spread binding',`pub fnc main():int{
    const row=infer record{...missing,y:2};
    return row.y;
  }`],
  ...[
    ['empty comma marker','const r=(:,);'],
    ['duplicate mixed separators','const r=(:,a:1,a=2);'],
    ['missing lexical capture','const r=(:,missing);'],
    ['forward lexical capture','const r=(:,a);const a=42;'],
    ['positional record item','const r=(:,a:1,2);'],
    ['bare capture on RHS','const a=42;const r=(:,a: :a);'],
    ['wrong key domain','const r=(:, "first name"=1);'],
    ['wrong wrapper','const Tuple r=(:,a:1);'],
  ].map(([name,body])=>[name,'pub fnc main():int{'+body+'return 0;}'])
];

const compiler=process.env.ORESLANG_LLVM_COMPILER;
const clang=process.env.CLANG || 'clang';
const mandatory=process.env.ATTO_WASM_AGGREGATE_REAL_GUEST==='1';

test('opt-in cannot bypass compiler pin even for a valid source snapshot',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'atto-wasm-pin-'));
  try{
    const fake=join(directory,'compiler');
    const source=join(directory,'source.atto');
    const output=join(directory,'output.wasm');
    await writeFile(fake,'not executable',{mode:0o700});
    await writeFile(source,cases[0][1]);
    await assert.rejects(
      compileOresToWasm({compiler:fake,source,output,
        experimentalStackAggregate:true,publication:'atomic'}),
      /requires exact compiler SHA-256 pin/);
  }finally{await rm(directory,{recursive:true,force:true});}
});

test('exact LLVM compiler produces real inferred aggregate wasm32 guests', {
  skip:mandatory?false:'requires real guest release gate: npm run test:aggregate-real-guest'
},async()=>{
  assert.ok(compiler,'real aggregate Wasm32 gate requires ORESLANG_LLVM_COMPILER');
  const compilerPath=resolve(compiler);
  // The expected digest must come from independent build/CI admission rather
  // than hashing whichever executable the test runner was handed and trusting
  // that self-derived value as a pin.
  const digest=process.env.ATTO_WASM_AGGREGATE_COMPILER_SHA256;
  const sourceRevision=process.env.ATTO_WASM_AGGREGATE_LLVM_SOURCE_SHA;
  assert.match(digest||'',/^[0-9a-f]{64}$/,
    'real guest verification requires an independently supplied compiler SHA-256');
  assert.match(sourceRevision||'',/^[0-9a-f]{40}$/,
    'real guest verification requires an exact LLVM source commit SHA');
  // The source revision is a caller claim, not proof of binary derivation.
  // A trusted CI build receipt must independently establish that relationship.
  const compilerSnapshot=await readBoundedRegularFile(compilerPath,256*1024*1024,
    'aggregate compiler exceeds the 256 MiB verifier limit');
  const actualDigest=createHash('sha256').update(compilerSnapshot.bytes).digest('hex');
  assert.equal(actualDigest,digest,
    'compiler executable bytes differ from the independent expected SHA-256');
  assert.deepEqual(cases.map(x=>x[2]),[42,43,44,42,42,42,42,42,42,45,46,321,321],
    'different programs must not all accept an arbitrary constant-returning compiler');
  for(const [name,sourceText,expected] of cases){
    const dir=await mkdtemp(join(tmpdir(),'atto-wasm-aggregate-'));
    try{
      const source=join(dir,'program.atto');
      const output=join(dir,'program.wasm');
      await writeFile(source,sourceText,{flag:'wx'});
      await compileOresToWasm({
        compiler:compilerPath,compilerSha256:digest,source,output,clang,
        experimentalStackAggregate:true,publication:'legacy'
      });
      const binary=await readFile(output);
      const module=new WebAssembly.Module(binary);
      const instance=new WebAssembly.Instance(module,{});
      assert.equal(instance.exports.main(),BigInt(expected),name);
      assert.equal(await readFile(source,'utf8'),sourceText,
        'compiler modified source for '+name);
    }finally{await rm(dir,{recursive:true,force:true});}
  }
  // Negative controls must use the SAME real compiler and pinned compiler
  // bytes; no mock/stdout heuristic can count as native compiler rejection.
  for(const [name,sourceText] of rejectedCases){
    const dir=await mkdtemp(join(tmpdir(),'atto-wasm-aggregate-negative-'));
    try{
      const source=join(dir,'reject.atto');
      const output=join(dir,'reject.wasm');
      await writeFile(source,sourceText,{flag:'wx'});
      await assert.rejects(
        compileOresToWasm({compiler:compilerPath,compilerSha256:digest,
          source,output,clang,experimentalStackAggregate:true,publication:'legacy'}),
        /command failed|unsupported|diagnostic|rejected|invalid|error/i,
        name+' must be rejected by the actual compiler');
      assert.deepEqual((await readdir(dir)).sort(),
        ['reject.atto'],name+' must leave no wasm/IR/release artifacts');
      assert.equal(await readFile(source,'utf8'),sourceText,
        name+' must not mutate rejected source');
    }finally{await rm(dir,{recursive:true,force:true});}
  }
});
