import test from "node:test";
import assert from "node:assert/strict";
import {assertCheckedOverflowIr,isSignedI64OverflowDiagnostic} from "../scripts/checked-overflow-ir.mjs";

// Independent hand-authored LLVM fixture; no private Oreslang source or stub
// compiler. These checks only establish that the IR admission logic rejects
// dangling or unrelated trap paths, not that Oreslang emits compliant IR.
const valid = [
  'target triple = "wasm32-unknown-unknown"',
  'declare { i64, i1 } @llvm.sadd.with.overflow.i64(i64, i64)',
  'declare void @llvm.trap()',
  'define i64 @main() {',
  'entry:',
  '  %i64.checked.pair = call { i64, i1 } @llvm.sadd.with.overflow.i64(i64 1, i64 2)',
  '  %i64.checked.value = extractvalue { i64, i1 } %i64.checked.pair, 0',
  '  %i64.checked.overflow = extractvalue { i64, i1 } %i64.checked.pair, 1',
  '  br i1 %i64.checked.overflow, label %i64.overflow.trap, label %i64.checked.continue',
  'i64.overflow.trap: ; preds = %entry',
  '  call void @llvm.trap()',
  '  unreachable',
  'i64.checked.continue: ; preds = %entry',
  '  ret i64 %i64.checked.value',
  '}'
].join("\n")+"\n";

test("paired signed overflow SSA flag -> guarded llvm.trap admitted",()=>{
  assert.doesNotThrow(()=>assertCheckedOverflowIr(valid,"sadd"));
});

test("signed overflow witness rejects wrong operation, no triple or missing trap",()=>{
  assert.throws(()=>assertCheckedOverflowIr(valid,"smul"),/required signed-i64/);
  assert.throws(()=>assertCheckedOverflowIr(valid.replace(
    'target triple = "wasm32-unknown-unknown"','; target triple = "wasm32-unknown-unknown"'),"sadd"),/target triple/);
  assert.throws(()=>assertCheckedOverflowIr(valid.replace(
    'call void @llvm.trap()', 'call void @other()'),"sadd"),/conditional trap/);
});

test("unrelated and unguarded traps cannot impersonate checked overflow",()=>{
  assert.throws(()=>assertCheckedOverflowIr(valid.replace(
    '  ret i64 %i64.checked.value',
    '  call void @llvm.trap()\n  unreachable\n  ret i64 %i64.checked.value'),"sadd"),/conditional trap/);
  assert.throws(()=>assertCheckedOverflowIr(valid.replace(
    'br i1 %i64.checked.overflow',
    'br i1 %unrelated.condition'),"sadd"),/conditional trap/);
  assert.throws(()=>assertCheckedOverflowIr(valid.replace(
    '  br i1 %i64.checked.overflow',
    '  ; br i1 %i64.checked.overflow'),"sadd"),/conditional trap/,
    "commented-out branch must not count as a real overflow guard");
  const wrongOperationIsUnused=valid.replace(
    '  br i1 %i64.checked.overflow',
    '  %unused = call { i64, i1 } @llvm.smul.with.overflow.i64(i64 2, i64 3)\n  br i1 %i64.checked.overflow');
  assert.throws(()=>assertCheckedOverflowIr(wrongOperationIsUnused,"smul"),
    /operation-specific/);

  assert.throws(()=>assertCheckedOverflowIr(valid.replace(
    'extractvalue { i64, i1 } %i64.checked.pair, 1',
    'extractvalue { i64, i1 } %unrelated.pair, 1'),"sadd"),/conditional trap/);
});

test("checked intrinsics in an uncalled helper cannot certify main",()=>{
  const decoy=valid.replace("define i64 @main() {","define i64 @decoy() {")+
    "define i64 @main() {\nentry:\n  ret i64 42\n}\n";
  assert.throws(()=>assertCheckedOverflowIr(decoy,"sadd"),/required signed-i64/);
  assert.throws(()=>assertCheckedOverflowIr(valid+valid,
    "sadd"),/exactly one i64 guest main body/);
});


test("only an i64-specific compiler diagnostic qualifies as overflow refusal",()=>{
  for (const error of [
    "command failed (/tmp/compiler-exact): oreslang-llvmc: checked i64 overflow",
    "oreslang-llvmc: signed integer out of range",
    "oreslang-llvmc: invalid i64 literal",
    "oreslang-llvmc: arithmetic out of bounds"
  ]) assert.equal(isSignedI64OverflowDiagnostic(Error(error)),true,error);
  for (const unrelated of [
    "command failed (/tmp/compiler-exact): oreslang-llvmc: input file missing",
    "oreslang-llvmc: failed to open overflow.ores (not found)",
    "oreslang-llvmc: unknown compiler flag",
    "oreslang-llvmc: wasm32 target unsupported",
    "clang: arithmetic overflow",
    "worker failed: wasm runtime trap: unreachable",
    "oreslang-llvmc: invalid syntax\nother tool: overflow"
  ]) assert.equal(isSignedI64OverflowDiagnostic(Error(unrelated)),false,unrelated);
});

const linked=[
 'target triple = "wasm32-unknown-unknown"',
 'declare { i64, i1 } @llvm.sadd.with.overflow.i64(i64, i64)',
 'declare { i64, i1 } @llvm.ssub.with.overflow.i64(i64, i64)',
 'declare void @llvm.trap()',
 'define internal i64 @calculate(i64 %a, i64 %b) {',
 'entry:',
 '  %a.slot = alloca i64, align 8',
 '  %b.slot = alloca i64, align 8',
 '  store i64 %a, ptr %a.slot, align 8',
 '  store i64 %b, ptr %b.slot, align 8',
 '  %x = load i64, ptr %a.slot, align 8',
 '  %y = load i64, ptr %b.slot, align 8',
 '  %add.checked = call { i64, i1 } @llvm.sadd.with.overflow.i64(i64 %x, i64 %y)',
 '  %add.value = extractvalue { i64, i1 } %add.checked, 0',
 '  %add.overflow = extractvalue { i64, i1 } %add.checked, 1',
 '  br i1 %add.overflow, label %add.trap, label %add.ok',
 'add.trap:',
 '  call void @llvm.trap()',
 '  unreachable',
 'add.ok:',
 '  %sub.checked = call { i64, i1 } @llvm.ssub.with.overflow.i64(i64 %add.value, i64 %y)',
 '  %sub.value = extractvalue { i64, i1 } %sub.checked, 0',
 '  %sub.overflow = extractvalue { i64, i1 } %sub.checked, 1',
 '  br i1 %sub.overflow, label %sub.trap, label %sub.ok',
 'sub.trap:',
 '  call void @llvm.trap()',
 '  unreachable',
 'sub.ok:',
 '  ret i64 %sub.value',
 '}',
 'define i64 @main() {',
 'entry:',
 '  %result = call i64 @calculate(i64 9223372036854775807, i64 1)',
 '  ret i64 %result',
 '}'
].join("\n")+"\n";
test("admit direct-return checked helper, including intermediate overflow",()=>{
 assert.doesNotThrow(()=>assertCheckedOverflowIr(linked,"sadd"));
 assert.throws(()=>assertCheckedOverflowIr(linked,"ssub"),/admitted direct-call witness/);
});
test("direct helper witness rejects safe inputs, decoy calls and unchecked flow",()=>{
 for(const [from,to] of [
  ['i64 9223372036854775807, i64 1','i64 40, i64 2'],
  ['ret i64 %result','ret i64 42'],
  ['@calculate(i64 922','@other(i64 922'],
  ['br i1 %add.overflow,','br i1 %sub.overflow,'],
  ['label %add.trap, label %add.ok','label %add.ok, label %add.trap'],
  ['call void @llvm.trap()','call void @other()'],
  ['%add.checked, 1','%sub.checked, 1'],
  ['store i64 %a, ptr %a.slot','store i64 %a, ptr %unknown'],
  ['ret i64 %sub.value','ret i64 %add.value'],
  ['add.ok:','add.ok:\n  call void @other()'],
  ['sub.ok:','dead:\n  unreachable\nsub.ok:'],
  ['i64 9223372036854775807, i64 1','i64 9223372036854775808, i64 1']
 ]) {
  const bad=linked.replace(from,to);assert.notEqual(bad,linked);
  assert.throws(()=>assertCheckedOverflowIr(bad,"sadd"),/admitted direct-call witness/,from);
 }
});

test("checked negative literal preparation reaches the actual helper fault",()=>{
 const base=linked.slice(0,linked.indexOf('define i64 @main() {'));
 const prefix=[
  'define i64 @main() {','entry:',
  '  %neg.checked = call { i64, i1 } @llvm.ssub.with.overflow.i64(i64 0, i64 1)',
  '  %neg.value = extractvalue { i64, i1 } %neg.checked, 0',
  '  %neg.overflow = extractvalue { i64, i1 } %neg.checked, 1',
  '  br i1 %neg.overflow, label %neg.trap, label %neg.ok',
  'neg.trap:', '  call void @llvm.trap()', '  unreachable', 'neg.ok:'
 ].join("\n")+"\n";
 const single=(op)=>base.slice(0,base.indexOf('  %sub.checked = call'))
   .replaceAll('llvm.sadd.with.overflow.i64','llvm.'+op+'.with.overflow.i64')
   +'  ret i64 %add.value\n}\n';
 const make=(op,n)=>single(op)+prefix+'  %result = call i64 @calculate(i64 '+n+', i64 %neg.value)\n  ret i64 %result\n}\n';
 for(const [op,n] of [['smul','-9223372036854775808'],['sadd','-9223372036854775808'],['ssub','9223372036854775807']])
  assert.doesNotThrow(()=>assertCheckedOverflowIr(make(op,n),op));
 const safe=make('sadd','40');
 assert.throws(()=>assertCheckedOverflowIr(safe,'sadd'),/direct-call witness/);
 const valid=make('smul','-9223372036854775808');
 for(const [from,to] of [
  ['i64 0, i64 1','i64 0, i64 0'],
  ['i64 0, i64 1','i64 0, i64 9223372036854775808'],
  ['br i1 %neg.overflow,','br i1 %neg.value,'],
  ['label %neg.trap, label %neg.ok','label %neg.ok, label %neg.trap'],
  ['i64 %neg.value)','i64 %neg.overflow)'],
  ['i64 %neg.value)','i64 -1)'],
  ['%result = call i64','%neg.value = call i64'],
  ['neg.ok:','neg.ok:\n  call void @other()']
 ]) {
  const changed=valid.replace(from,to);assert.notEqual(changed,valid);
  assert.throws(()=>assertCheckedOverflowIr(changed,'smul'),/direct-call witness/);
 }
});
