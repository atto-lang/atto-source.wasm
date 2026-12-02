// Host-only controls for the pinned compiler's arithmetic type diagnostic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {semanticCompilerRejection} from '../src/oresllm-compiler-evidence.mjs';
const diagnostic='oreslang-llvmc: native scalar type mismatch: arithmetic requires int at byte 35 [file: main.atto]';
function failure(text=diagnostic, fields={}, command='/tmp/compiler-exact') {
  return Object.assign(new Error(`command failed (${command}): ${text}\n`), {
    status:1, signal:null, stdout:'', stderr:text+'\n', ...fields
  });
}
test('exact native type rejection with exit 1 and no IR',()=>assert.equal(semanticCompilerRejection(failure()),true));
test('native type rejection without optional source basename',()=>assert.equal(semanticCompilerRejection(failure(diagnostic.split(' [file:')[0])),true));
for (const [label, make] of [
  ['original missing metadata',()=>new Error(`command failed (/tmp/compiler-exact): ${diagnostic}`)],
  ['compiler exit zero',()=>failure(diagnostic,{status:0})],
  ['compiler exit two',()=>failure(diagnostic,{status:2})],
  ['compiler signal',()=>failure(diagnostic,{signal:'SIGSEGV'})],
  ['partial IR',()=>failure(diagnostic,{stdout:'define i64 @main()'} )],
  ['process error',()=>failure(diagnostic,{code:'EACCES'})],
  ['process cause',()=>failure(diagnostic,{cause:new Error('spawn failed')})],
  ['linker diagnostic',()=>failure(diagnostic,{},'/usr/bin/clang')],
  ['late timeout',()=>failure(diagnostic+'\nexit 124')],
  ['late resource failure',()=>failure(diagnostic+'\\nout of memory')],
  ['unrecognized type message',()=>failure('oreslang-llvmc: native scalar type mismatch: arbitrary at byte 35')],
  ['missing byte offset',()=>failure('oreslang-llvmc: native scalar type mismatch: arithmetic requires int')]
]) test('does not accept '+label,()=>assert.equal(semanticCompilerRejection(make()),false));
