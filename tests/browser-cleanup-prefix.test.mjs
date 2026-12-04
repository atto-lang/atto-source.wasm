// Delegated Rust browser compiler target, not an independent frontend.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
const required=process.env.ATTO_CLEANUP_BROWSER_REQUIRED==='1';
const head='e4841b8d1bbdb150649533d52641415704a8470c';
test('browser compiler executes cleanup capture prefixes and rejects suspended cleanup',{skip:!required},async()=>{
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
  const module=new WebAssembly.Module(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module),[]);
  const compiler=await createCompiler(bytes);
  function observe(source,expected,trace){
    const result=compiler.compile(source);
    assert.equal(result.ok,true,JSON.stringify(result.diagnostics));
    const again=compiler.compile(source);
    assert.equal(again.ok,true);
    assert.deepEqual(result.wasm,again.wasm);
    const mod=new WebAssembly.Module(result.wasm);
    let stdout='',memory;
    const observer={print_i64:v=>stdout+=String(v),print_bool:v=>stdout+=v?'true':'false',
      print_f64:v=>stdout+=String(v),print_newline:()=>stdout+='\n',
      print_str:(p,n)=>stdout+=new TextDecoder().decode(new Uint8Array(memory.buffer,p,n))};
    for(const i of WebAssembly.Module.imports(mod)){
      assert.equal(i.module,'atto');assert.equal(i.kind,'function');assert.ok(Object.hasOwn(observer,i.name));
    }
    const x=new WebAssembly.Instance(mod,{atto:observer}).exports;
    memory=x.memory;
    assert.equal(x.main(),expected);
    assert.equal(x.panic_code.value,0);
    assert.equal(stdout,trace);
  }
  for(let fail=0;fail<=4;fail++){
    const source=`fnc capture(int n): int {
      stdio.println(n);
      if n eq ${fail} then raise Error("capture failure"); fi
      return n + 10;
    }
    pub fnc main(): int {
      recover |err, cursor| -> { stdio.println(err.message); return 42; };
      defer { stdio.println("prior"); };
      defer (|int a, int b, int c, int d| -> _ -> {
        stdio.println(a); stdio.println(b); stdio.println(c); stdio.println(d);
      })(capture(0),capture(1),capture(2),capture(3));
      return 7;
    }`;
    const trace=Array.from({length:Math.min(fail+1,4)},(_,i)=>i+'\n').join('')+
      (fail<4?'prior\ncapture failure\n':'10\n11\n12\n13\nprior\n');
    observe(source,fail<4?42n:7n,trace);
    const denied=compiler.compile('pub susp fnc main(): int { defer { stdio.println("cleanup"); }; await sleeper(1ms); return 42; }');
    assert.equal(denied.ok,false);
    assert.equal('wasm' in denied,false);
    assert.match(denied.diagnostics[0].message,/E_UNSUPPORTED/);
    observe('pub fnc main(): int { return 42; }',42n,'');
  }
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('rev-parse','HEAD^{tree}'),tree);
  console.log('BROWSER_CLEANUP_PREFIX_PASS cases=5 denials=5 recovery=5',head,tree,digest);
});
