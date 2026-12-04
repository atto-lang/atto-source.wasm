import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';
import {BufferedStdioHost} from '../src/buffered-stdio-host.mjs';

const head='12a22f3c42c526cede7c43ca4b6de3c752cca441';
const tree='e349ffb6d9c3368748722f0ad863196be4631af6';
const required=process.env.ATTO_STATIC_STDIO_BROWSER_REQUIRED==='1';
const wrap=body=>'pub fnc main(): int { '+body+' return 7; }';
test('pinned real browser compiler emits exact static stdio guest records',{skip:!required},async()=>{
  const root=process.env.ATTO_BROWSER_SOURCE_ROOT,file=process.env.ATTO_BROWSER_COMPILER,digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
  assert.ok(root&&isAbsolute(root)&&file&&isAbsolute(file));
  assert.match(digest??'',/^[a-f0-9]{64}$/);
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:10000}).trim();
  assert.equal(git('rev-parse','HEAD'),head);assert.equal(git('rev-parse','HEAD^{tree}'),tree);
  assert.equal(git('status','--porcelain','--untracked-files=no'),'');
  const bytes=await readFile(file);assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
  await verifyCompilerBytes(bytes,digest,bytes.length);
  const compiler=await createCompiler(bytes);
  const source=wrap('stdio.print("a",42,true);stdio.println("a",42,true);stdio.log("a",42,true);stdio.print();stdio.println();stdio.log();stdio.log("a","","b");stdio.log(-9223372036854775808,9223372036854775807);');
  const expected=['a42true','a42true\n','a 42 true\n','\n','\n','a  b\n','-9223372036854775808 9223372036854775807\n'];
  const run=async(guestSource=source,expectedRecords=expected)=>{
    const compiled=compiler.compile(guestSource);assert.equal(compiled.ok,true,JSON.stringify(compiled.diagnostics));
    const mod=new WebAssembly.Module(compiled.wasm);
    assert.deepEqual(WebAssembly.Module.imports(mod).map(i=>i.module+'.'+i.name),['atto.print_str']);
    const records=[],delivered=[];let instance;
    const queue=new BufferedStdioHost(async s=>{delivered.push(s);},8,1024,8,256);
    const decoder=new TextDecoder('utf-8',{fatal:true});
    instance=new WebAssembly.Instance(mod,{atto:{print_str(ptr,len){
      const memory=instance.exports.memory.buffer;
      assert.ok(Number.isInteger(ptr)&&Number.isInteger(len)&&ptr>=0&&len>=0&&ptr<=memory.byteLength&&len<=memory.byteLength-ptr);
      const text=decoder.decode(new Uint8Array(memory,ptr,len));records.push(text);
      // Synchronous callback is admitted only when capacity is available.
      // No asynchronous guest parking claim; pressure fails closed.
      assert.notEqual(text,'','empty output callback');assert.equal(queue.tryAdmitImmediate(text)?.ok,true);
    }}});
    assert.equal(instance.exports.main(),7n);
    assert.deepEqual(records,expectedRecords);
    assert.equal((await queue.seal()).ok,true);await queue.quiescence;
    assert.deepEqual(delivered,expectedRecords);
    assert.deepEqual(queue.accounting,{acceptedRecords:0,acceptedBytes:0,pendingRecords:0,pendingBytes:0});
  };
  await run();
  for(const body of ['stdio.log(1+2);','stdio.log('+Array(33).fill('1').join(',')+');','stdio.log(9223372036854775808);']){
    const r=compiler.compile(wrap(body));assert.equal(r.ok,false);assert.equal('wasm' in r,false);await run();
  }
  const corpusPath=process.env.ATTO_SHARED_STDIO_CORPUS;
  assert.ok(corpusPath&&isAbsolute(corpusPath),'canonical corpus required');
  const raw=await readFile(corpusPath);
  const blob=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');
  assert.equal(blob,'5576bb41898bcad07854216ce9b06f91dc800c76');
  const doc=JSON.parse(raw);
  assert.deepEqual([doc.positive.length,doc.negative.length],[41,3]);
  let records=0;
  for(const v of doc.positive){
    assert.equal(v.exit_code,7);
    const expectedRecords=v.record_utf8_hex.map(h=>new TextDecoder('utf-8',{fatal:true}).decode(Buffer.from(h,'hex')));
    assert.equal(Buffer.concat(expectedRecords.map(s=>Buffer.from(s,'utf8'))).toString('hex'),v.stdout_utf8_hex);
    await run(v.source,expectedRecords);records+=expectedRecords.length;
  }
  for(const v of doc.negative){
    const r=compiler.compile(v.source);assert.equal(r.ok,false,v.id);assert.equal('wasm' in r,false,v.id);
    await run(); // positive recovery after every rejection
  }
  assert.equal(records,121);
  console.log('BROWSER_SHARED_STDIO_RECEIPT',JSON.stringify({blob,head,tree,digest,positive:41,negative:3,records,recovery:3,emptyCallbacks:0}));
  console.log('BROWSER_STATIC_STDIO_RECEIPT',JSON.stringify({head,tree,digest,positive:4,negative:3,recordCallbacks:28,deliveredRecords:28,scope:'original baseline only; shared and recovery counts separate'}));
});
