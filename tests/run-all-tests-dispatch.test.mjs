// Harness-only controls. The reducer is compiled; the delivery wrapper is a
// synthetic subprocess, never evidence of a real LLVM compiler or guest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const fixtures = ['actor-terminal-drain-wasm', 'supervisor-stop-terminal-drain',
  'supervisor-stop-drain-fixedpoint', 'supervisor-stop-physical-receipt', 'supervisor-stop-node-worker'];
const delivery = 'attoxp-delivery-v1.test.mjs';
const body = (name, extra = '') => `import assert from 'node:assert/strict';\nimport {appendFileSync,readFileSync} from 'node:fs';\n${extra}\nappendFileSync('observed.txt',${JSON.stringify(name+'\n')});\n`;
const reducer = `const {instance}=await WebAssembly.instantiate(readFileSync(process.argv[2]));
assert.equal(instance.exports.actor_terminal_drain_step(0,0),1);`;
const cleanEnv = `assert.equal(process.env.ATTO_DISPATCH_SYNTHETIC,undefined);`;
const deliveryEnv = `assert.equal(process.env.ATTO_DISPATCH_SYNTHETIC,'delivery-only');`;

function scenario(t, kind) {
  const root=mkdtempSync(join(tmpdir(),'atto-dispatch-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const dir of ['scripts','runtime','tests','src','scratch']) mkdirSync(join(root,dir));
  for(const path of ['scripts/run-all-tests.mjs','runtime/actor_terminal_drain.c'])
    copyFileSync(new URL('../'+path,import.meta.url),join(root,path));
  for(const name of fixtures) {
    if(kind==='missing-fixture'&&name===fixtures[0]) continue;
    writeFileSync(join(root,'tests',name+'.test.mjs'),body(name,reducer+'\n'+cleanEnv)+
      (kind==='fixture-fails'&&name===fixtures[0]?'process.exitCode=7;\n':''));
  }
  if(kind!=='missing-delivery') writeFileSync(join(root,'tests',delivery),body('delivery',deliveryEnv)+
    (kind==='delivery-fails'?'process.exitCode=8;\n':''));
  writeFileSync(join(root,'src','ordinary.test.mjs'),body('ordinary',cleanEnv)+
    (kind==='ordinary-fails'?'process.exitCode=9;\n':''));
  // Stub only the dedicated wrapper in this isolated synthetic tree. Assert
  // its exact invocation and check its environment never reaches other lanes.
  writeFileSync(join(root,'scripts','with-attoxp-llvm-compiler.sh'),[
    'set -eu','test "$#" -eq 3','test "$2" = --test',
    'test "$3" = tests/attoxp-delivery-v1.test.mjs',
    kind==='wrapper-fails'?'exit 17':'export ATTO_DISPATCH_SYNTHETIC=delivery-only',
    'exec "$@"',''].join('\n'));
  if(kind==='compile-fails') writeFileSync(join(root,'runtime','actor_terminal_drain.c'),'#error controlled compile failure\n');
  const env={...process.env,TMPDIR:join(root,'scratch')};
  delete env.NODE_TEST_CONTEXT; delete env.ATTO_DISPATCH_SYNTHETIC;
  const result=spawnSync(process.execPath,['scripts/run-all-tests.mjs'],{cwd:root,env,encoding:'utf8',timeout:60000});
  assert.ifError(result.error); assert.equal(result.signal,null);
  assert.equal(result.status,kind==='pass'?0:1,result.stdout+result.stderr);
  assert.deepEqual(readdirSync(join(root,'scratch')),[]);
  const observedPath=join(root,'observed.txt');
  if(kind.startsWith('missing-')) {
    assert.match(result.stderr,/Missing required fixture test/);
    assert.throws(()=>readFileSync(observedPath),{code:'ENOENT'});
    return;
  }
  const observed=readFileSync(observedPath,'utf8').trim().split('\n').sort();
  const expected=['ordinary',...(kind==='compile-fails'?[]:fixtures),...(kind==='wrapper-fails'?[]:['delivery'])].sort();
  assert.deepEqual(observed,expected,'wrong lane execution or duplicate invocation');
  if(kind==='compile-fails') assert.match(result.stderr,/All five terminal-drain fixture tests NOT_EXECUTED/);
  if(kind==='fixture-fails') assert.match(result.stderr,/FAILED tests\/actor-terminal-drain-wasm/);
  if(kind==='wrapper-fails'||kind==='delivery-fails') assert.match(result.stderr,/FAILED tests\/attoxp-delivery-v1/);
  if(kind==='ordinary-fails') assert.match(result.stderr,/FAILED ordinary Node test discovery/);
}
for(const kind of ['pass','missing-fixture','missing-delivery','compile-fails','fixture-fails','wrapper-fails','delivery-fails','ordinary-fails'])
  test('full-suite dispatcher: '+kind,t=>scenario(t,kind));
