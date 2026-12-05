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

test('typed scalar rejection requires real compiler process evidence and exact staged diagnostic',()=>{
 const line='oreslang-llvmc: arithmetic requires int, got bool at byte 34';
 const observed=line+' [file: source.atto]\n';
 const make=(diagnostic,fields={})=>Object.assign(
   new Error('command failed (/tmp/isolated/compiler-exact): '+diagnostic),
   {status:1,signal:null,stdout:'',stderr:diagnostic,...fields});
 for(const diagnostic of [line,observed,line+' [file: source.ores]\r\n',
   observed.replace('bool','string')]) {
   assert.equal(semanticCompilerRejection(make(diagnostic)),true,diagnostic);
 }
 for(const fields of [
   {status:0},{status:2},{status:124},{status:undefined},{signal:'SIGKILL'},
   {code:'EACCES'},{stdout:'partial LLVM IR'},{stdout:undefined},
   {stderr:undefined},{stderr:line},{stderr:observed+'other line'}
 ]) assert.equal(semanticCompilerRejection(make(observed,fields)),false,JSON.stringify(fields));
 for(const diagnostic of [
   observed.replace('source.atto','other.atto'), observed.replace('source.atto','../source.atto'),
   observed.replace('source.atto','source.cpp'), observed.replace('bool','float'),
   observed.replace('34','-1'), observed.replace('oreslang-llvmc: ',''),
   observed+'spawn EACCES',observed+'out of memory',observed+'other failure'
 ]) assert.equal(semanticCompilerRejection(make(diagnostic)),false,diagnostic);
 assert.equal(semanticCompilerRejection(new Error('command failed (/tmp/compiler-exact): '+observed)),false);
 assert.equal(semanticCompilerRejection(Object.assign(new Error('command failed (clang): '+observed),{status:1,signal:null,stdout:'',stderr:observed})),false);
});

test('independent staged Boolean diagnostic requires matching process evidence',()=>{
 const stderr='oreslang-llvmc: arithmetic requires int, got bool at byte 34 [file: source.atto]\n';
 const front={status:1,signal:null,stdout:'',stderr};
 const bridge={...front,message:'command failed (/tmp/compiler-exact): '+stderr};
 assert.equal(exactScalarTypeRejection(bridge,front),true);
 for(const delta of [{status:0},{status:124},{signal:'SIGKILL'},{code:'EACCES'},{cause:new Error('spawn')},{stdout:'partial IR'},{stderr:stderr+'extra'},{message:bridge.message+'extra'},{message:'command failed (clang): '+stderr}])
   assert.equal(exactScalarTypeRejection({...bridge,...delta},front),false);
 for(const delta of [{status:124},{signal:'SIGTERM'},{error:new Error('timeout')},{stdout:'partial IR'},{stderr:stderr.replace('34','35')},{stderr:stderr.replace('source.atto','main.atto')}])
   assert.equal(exactScalarTypeRejection(bridge,{...front,...delta}),false);
 for(const bad of [stderr.replace('bool','string'),stderr.replace('34','-1'),stderr.replace('source.atto','../source.atto'),stderr+'extra',stderr.replace(' [file: source.atto]','')])
   assert.equal(exactScalarTypeRejection({...bridge,stderr:bad,message:'command failed (/tmp/compiler-exact): '+bad},{...front,stderr:bad}),false);
});

test('staged denial evidence requires one complete diagnostic and explicit process status',()=>{
 const line='oreslang-llvmc: arithmetic requires int, got bool at byte 34 [file: source.atto]';
 const check=(stderr,extra={})=>{
   const front={status:1,signal:null,stdout:'',stderr,...extra};
   const bridge={status:1,signal:null,stdout:'',stderr,message:'command failed (/tmp/compiler-exact): '+stderr};
   return exactScalarTypeRejection(bridge,front);
 };
 for(const ending of ['', '\n', '\r\n']) assert.equal(check(line+ending),true);
 for(const ending of ['\n\n','\r\n\n','\r','\n\r','\nextra\n','\n\nextra']) assert.equal(check(line+ending),false);
 assert.equal(check(line+'\n',{error:null}),false);
 assert.equal(check(line+'\n',{signal:undefined}),false);
 assert.equal(check(line.replace('source.atto','main.atto')+'\n'),false);
});
