// HOST-ONLY diagnostic classifier controls, not native Wasm guest execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import {assertPinnedCompilerSha256,semanticCompilerRejection,exactScalarTypeRejection} from '../src/oresllm-compiler-evidence.mjs';
const good='a'.repeat(64);
test('canonical 64-char lowercase compiler binary pin accepted',()=>{
 assert.equal(assertPinnedCompilerSha256(good),good);
});
for(const [label,v] of [
 ['unset',undefined],['blank',''],['uppercase','A'.repeat(64)],
 ['short','a'.repeat(63)],['long','a'.repeat(65)],
 ['path','/tmp/compiler-exact'],['nonhex','z'.repeat(64)],
 ['number',64]
]){
 test('compiler pin reject '+label,()=>assert.throws(()=>assertPinnedCompilerSha256(v),/compiler SHA-256 pin/));
}
for(const [label,s] of [
 ['unexpected syntax','command failed (/tmp/compiler-exact): unexpected token'],
 ['invalid operator','command failed (/tmp/compiler-exact): invalid operator at byte 15'],
 ['missing identifier','command failed (/tmp/compiler-exact): unbound identifier'],
 ['unsupported division','command failed (/tmp/compiler-exact): division requires float lowering']
]){
 test('semantic compiler reject '+label,()=>assert.equal(semanticCompilerRejection(new Error(s)),true));
}
for(const [label,s] of [
 ['native async modifier','command failed (/tmp/compiler-exact): legacy async modifier forbidden; use suspends'],
 ['native critical-suspends','command failed (/tmp/compiler-exact): critical suspends modifier combination forbidden'],
 ['native suspends-critical','command failed (/tmp/compiler-exact): suspends critical fnc modifier is disallowed']
]){
 test('native effect diagnostic stays compiler-owned '+label,()=>{
   assert.equal(semanticCompilerRejection(new Error(s)),true);
 });
}
for(const s of [
 'command failed (clang): async modifier forbidden',
 'command failed (/tmp/compiler-exact): async modifier forbidden\\nspawn EACCES',
 'command failed (/tmp/compiler-exact): critical suspends modifier forbidden\\nout of memory',
 'command failed (/tmp/compiler-exact): async modifier forbidden\\nexit 124'
]){
 test('effect diagnostic cannot launder infrastructure failure '+s.slice(0,36),()=>{
   assert.equal(semanticCompilerRejection(new Error(s)),false);
 });
}
test('real multiline native compiler syntax diagnostics remain semantic rejects',()=>{
 assert.equal(semanticCompilerRejection(new Error(
   'command failed (/tmp/compiler-exact): invalid token at byte 13\\n' +
   '  at parser line 1\\n')),true);
});
test('late-line infrastructure failure cannot be laundered by first-line syntax',()=>{
 assert.equal(semanticCompilerRejection(new Error(
   'command failed (/tmp/compiler-exact): invalid token\\n' +
   'spawn EACCES on nested helper')),false);
});
for(const [label,s] of [
 ['missing compiler','ENOENT: compiler not found'],
 ['missing clang','command failed (clang): invalid wasm object'],
 ['missing digest','compiler binary SHA-256 does not match pinned hash'],
 ['timeout','command failed (/tmp/compiler-exact): timed out'],
 ['missing file after parser error','command failed (/tmp/compiler-exact): invalid token\nNo such file or directory'],
 ['segfault after parser error','command failed (/tmp/compiler-exact): unknown variable\nSegmentation fault'],
 ['signal after parser error','command failed (/tmp/compiler-exact): unexpected expression\nkilled by signal'],
 ['resource exhaustion','command failed (/tmp/compiler-exact): expected name\nout of memory'],
 ['digest error after syntax','command failed (/tmp/compiler-exact): syntax error\nSHA-256 mismatch'],
 ['timeout exit status','command failed (/tmp/compiler-exact): unknown token\nexit 124'],
 ['silent nonzero','command failed (/tmp/compiler-exact): exit 1'],
 ['spawn failure','command failed (/tmp/compiler-exact): spawn EACCES'],
 ['loader issue','command failed (/tmp/compiler-exact): Permission denied'],
 ['ambiguous message','command failed (/tmp/compiler-exact): failure'],
 ['missing file','command failed (/tmp/compiler-exact): no such file'],
 ['non-Error',null]
]){
 test('not semantic proof '+label,()=>assert.equal(semanticCompilerRejection(s===null?s:new Error(s)),false));
}

test('escaped legacy line boundaries and real newlines deny infrastructure failure consistently',()=>{
 for(const separator of ['\n','\r\n','\r','\\n','\\r\\n','\\r']){
   for(const failure of ['spawn EACCES','out of memory','exit 124'])
     assert.equal(semanticCompilerRejection(new Error('command failed (/tmp/compiler-exact): invalid token'+separator+failure)),false);
 }
});

test('exact scalar type denial requires independent identical process evidence',()=>{
 const stderr='oreslang-llvmc: arithmetic requires int, got bool at byte 35\n';
 const front={status:1,signal:null,stdout:'',stderr};
 const bridge={...front,message:'command failed (/tmp/compiler-exact): '+stderr};
 assert.equal(exactScalarTypeRejection(bridge,front),true);
 for(const change of [
   {status:0},{status:124},{signal:'SIGKILL'},{code:'EACCES'},{cause:new Error('spawn')},
   {stdout:'partial IR'},{stderr:stderr+'unexpected token'},{stderr:stderr.replace('bool','string')},
   {message:'command failed (clang): '+stderr},{message:bridge.message+'extra'}
 ]) assert.equal(exactScalarTypeRejection({...bridge,...change},front),false);
 for(const change of [{status:124},{signal:'SIGTERM'},{error:new Error('timeout')},
   {stdout:'partial IR'},{stderr:stderr+'other failure'},{stderr:stderr.replace('35','36')}])
   assert.equal(exactScalarTypeRejection(bridge,{...front,...change}),false);
 for(const bad of ['oreslang-llvmc: arithmetic requires int, got string at byte 35\n',
   'oreslang-llvmc: arithmetic requires int, got bool at byte -1\n',
   stderr+'other failure\n', 'unexpected syntax']) {
   assert.equal(exactScalarTypeRejection({...bridge,stderr:bad,message:'command failed (/tmp/compiler-exact): '+bad},{...front,stderr:bad}),false);
 }
});

test('staged scalar denial permits only the known source basename mapping',()=>{
 const base='oreslang-llvmc: arithmetic requires int, got bool at byte 34';
 const direct=base+' [file: main.atto]\n';
 const staged=base+' [file: source.atto]\n';
 const front={status:1,signal:null,stdout:'',stderr:direct};
 const bridge={status:1,signal:null,stdout:'',stderr:staged,message:'command failed (/tmp/compiler-exact): '+staged};
 assert.equal(exactScalarTypeRejection(bridge,front),true);
 const withStderr=(stderr)=>({...bridge,stderr,message:'command failed (/tmp/compiler-exact): '+stderr});
 for(const bad of [
   staged.replace('34','35'),staged.replace('bool','string'),
   staged.replace('source.atto','main.atto'),staged.replace('source.atto','other.atto'),
   staged.replace('source.atto','/tmp/source.atto'),base+'\n',
   staged+'\n',staged+'unexpected token\n',staged.replace('\n','\r\n')
 ]) assert.equal(exactScalarTypeRejection(withStderr(bad),front),false);
 for(const bad of [direct.replace('main.atto','source.atto'),direct.replace('main.atto','other.atto'),
   base+'\n',direct+'\n']) assert.equal(exactScalarTypeRejection(bridge,{...front,stderr:bad}),false);
 assert.equal(exactScalarTypeRejection({...bridge,message:'command failed (/tmp/compiler-exact): '+direct},front),false);
 assert.equal(exactScalarTypeRejection(bridge,{...front,signal:undefined}),false);
});
