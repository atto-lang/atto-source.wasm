// Actual delegated browser compiler; no independent frontend or vendored release claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const head='e1655c03dabdf35aacf4e7125d099fa56edd6a9e';
const required=process.env.ATTO_TASK_COOP_BROWSER_REQUIRED==='1';
test('actual browser compiler preserves bounded task turns and child admission order',{skip:!required},async()=>{
  const root=process.env.ATTO_BROWSER_SOURCE_ROOT;
  assert.ok(root&&isAbsolute(root));
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();
  assert.equal(git('rev-parse','HEAD'),head);
  const tree=git('rev-parse','HEAD^{tree}');
  assert.equal(git('status','--porcelain','--untracked-files=no'),'');
  const file=process.env.ATTO_BROWSER_COMPILER,digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
  assert.ok(file&&isAbsolute(file));assert.match(digest??'',/^[a-f0-9]{64}$/);
  const bytes=await readFile(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
  await verifyCompilerBytes(bytes,digest,bytes.length);
  const compiler=await createCompiler(bytes);
  function compile(source){
    const r=compiler.compile(source);
    assert.equal(r.ok,true,JSON.stringify(r.diagnostics));
    const mod=new WebAssembly.Module(r.wasm);
    assert.deepEqual(WebAssembly.Module.imports(mod),[]);
    return mod;
  }
  const mod=compile('pub susp fnc main(): int { let n = 0; if true then while n < 10000 do n = n + 1; done fi return n; }');
  let turns=0;
  for(let cycle=0;cycle<32;cycle++){
    const x=new WebAssembly.Instance(mod,{}).exports;
    const a=x.atto_task_main(),b=x.atto_task_main();
    for(let i=0;i<2;i++){
      assert.equal(x.atto_task_resume(a,0n),6);
      assert.equal(x.atto_task_resume(b,0n),6);
      turns+=2;
    }
    for(const h of [b,a]){
      assert.equal(x.atto_task_resume(h,0n),0);
      assert.equal(x.atto_task_result(h),10000n);
      x.atto_task_close(h);turns++;
    }
    assert.equal(x.panic_code.value,0);
  }
  const bad=compile('fnc bad(int n): int { return n * n; } susp fnc child(int a,int b): int { await sleeper(1ms); return a+b; } pub susp fnc main(): int { return await child(40,bad(4611686018427387904)); }');
  for(let i=0;i<16;i++){
    const x=new WebAssembly.Instance(bad,{}).exports;
    const a=x.atto_task_main();
    assert.throws(()=>x.atto_task_resume(a,0n),WebAssembly.RuntimeError);
    const bits=new Uint8Array(x.memory.buffer,0xfc000,16384).reduce((c,b)=>{for(let n=b;n;n>>>=1)c+=n&1;return c;},0);
    assert.equal(bits,1,'unpublished child allocation');
    const b=x.atto_task_main();
    assert.equal((b&0xffffffffn)-(a&0xffffffffn),552n);
  }
  const denied=compiler.compile('pub susp fnc main(): int { defer { stdio.println("cleanup"); }; await sleeper(1ms); return 42; }');
  assert.equal(denied.ok,false);
  assert.equal('wasm' in denied,false);
  assert.match(denied.diagnostics[0].message,/E_UNSUPPORTED/);
  assert.equal(new WebAssembly.Instance(compile('pub fnc main(): int { return 42; }'),{}).exports.main(),42n);
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('rev-parse','HEAD^{tree}'),tree);
  assert.equal(turns,192);
  console.log('BROWSER_TASK_COOP_PASS turns=192 child_denials=16 cleanup_denials=1 recovery=1',head,tree,digest);
});
