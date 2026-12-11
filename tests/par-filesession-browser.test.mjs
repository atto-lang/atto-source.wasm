import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {createCompiler,verifyCompilerBytes} from '../src/canonical-browser-compiler.mjs';

// Actual delegated Rust compiler running as Wasm through this repository's ABI.
// This tests source denial and scalar recovery, not a protocol guest runtime.
const head='a76e04dcf699b60bb4d6d6e41f6348f3b8536b10';
const tree='4c3607c8071699921bd39a515511b504674a61ac';
const cases=[
  {
    "name": "file-session-static-valid",
    "diagnostic": "E_PROTOCOL_RUNTIME_UNSUPPORTED",
    "blob": "6ba623687f5e2c93e6b9f9246b5dd44e0b091a4d"
  },
  {
    "name": "file-session-legacy-equivalent",
    "diagnostic": "E_PROTOCOL_RUNTIME_UNSUPPORTED",
    "blob": "c73ec72cf45e73c10f2adfcaf6b4ad1661225b9e"
  },
  {
    "name": "file-session-header-mismatch",
    "diagnostic": "E_PROTOCOL_HEADER_MISMATCH",
    "blob": "9e9212d8169130b7717b05cf983f099c5c22b4b5"
  },
  {
    "name": "file-session-terminal-outgoing",
    "diagnostic": "E_PROTOCOL_STATE",
    "blob": "66621bbe8a02e8bc41bda87eacf103a27ecd32dd"
  },
  {
    "name": "file-session-foreign-target",
    "diagnostic": "E_PROTOCOL_STATE",
    "blob": "267daf0a595c3166909e0f9a32b59255245d6341"
  },
  {
    "name": "file-session-consumed-handle",
    "diagnostic": "E_PROTOCOL_AFFINE_HANDLE",
    "blob": "ce4274b8fc5c5d5103e1420878526f1f96e1863f"
  },
  {
    "name": "file-session-read-after-close",
    "diagnostic": "E_PROTOCOL_ILLEGAL_MESSAGE_STATE",
    "blob": "44dcc99ffdb350d63f6a6b5d7f6a416420756bfe"
  },
  {
    "name": "file-session-read-before-open",
    "diagnostic": "E_PROTOCOL_ILLEGAL_MESSAGE_STATE",
    "blob": "a834d0245851e58a02f3b40e5cf63e4f468af0c7"
  }
];
const required=process.env.ATTO_PAR_BROWSER_REQUIRED==='1';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test('FileSession denial and scalar recovery through actual Wasm compiler ABI',{skip:!required},async()=>{
  const root=process.env.ATTO_BROWSER_SOURCE_ROOT;
  const compilerPath=process.env.ATTO_BROWSER_COMPILER;
  assert.ok(root&&isAbsolute(root)&&compilerPath&&isAbsolute(compilerPath));
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',timeout:10000}).trim();
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('rev-parse','HEAD^{tree}'),tree);
  assert.equal(git('status','--porcelain','--untracked-files=no'),'');
  const bytes=await readFile(compilerPath);
  const digest=process.env.ATTO_BROWSER_COMPILER_SHA256;
  assert.match(digest??'',/^[a-f0-9]{64}$/);
  assert.equal(hash(bytes),digest);
  await verifyCompilerBytes(bytes,digest,bytes.length);
  const compiler=await createCompiler(bytes);
  let denials=0,recoveries=0;
  for(const item of cases){
    const sourceBytes=await readFile(new URL('./fixtures/actor-protocol-typestate-v1/'+item.name+'.atto',import.meta.url));
    const oid=createHash('sha1').update('blob '+sourceBytes.length+'\0').update(sourceBytes).digest('hex');
    assert.equal(oid,item.blob,item.name);
    const source=new TextDecoder('utf-8',{fatal:true}).decode(sourceBytes);
    const result=compiler.compile(source,'wasm');
    assert.equal(result.ok,false,item.name);
    assert.ok(result.diagnostics.some(d=>d.message.includes(item.diagnostic)),JSON.stringify(result));
    assert.equal(Object.hasOwn(result,'wasm'),false);
    assert.equal(Object.hasOwn(result,'esm'),false);
    denials++;
    const recovery=compiler.compile('pub fnc main(): int { return 42; }','wasm');
    assert.equal(recovery.ok,true,JSON.stringify(recovery.diagnostics));
    const mod=new WebAssembly.Module(recovery.wasm);
    assert.deepEqual(WebAssembly.Module.imports(mod),[]);
    const guest=new WebAssembly.Instance(mod,{});
    assert.equal(guest.exports.main(),42n);
    assert.equal(guest.exports.panic_code.value,0);
    recoveries++;
  }
  assert.equal(denials,8);
  assert.equal(recoveries,8);
  console.log('PAR_BROWSER_DENIAL_RECEIPT',JSON.stringify({head,tree,digest,denials,recoveries,scope:'delegated Wasm compiler and scalar guest only'}));
});
