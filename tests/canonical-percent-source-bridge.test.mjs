import test from "node:test";
import assert from "node:assert/strict";
import {rejectRetiredSourceOperators} from "../scripts/compile-ores.mjs";
const encode=s=>new TextEncoder().encode(s);
test("legacy and canonical operator diagnostics identify physical UTF-8 offsets",()=>{
 const prefixes=["", "/* café */ ", "// 東京\n", "/* 😀 */ ", "/* % /* ^ */ */ ", "// comment\r", '"%" ', "'%' "];
 let count=0;
 for(const a of prefixes)for(const b of prefixes)for(const profile of ["legacy","canonical-i64-v5"]){
  const before=a+b+"7 ";
  const source=before+"% 3";
  const expected=encode(before).byteLength;
  assert.throws(()=>rejectRetiredSourceOperators(encode(source),profile),e=>
   e.message==="ATTO_REMOVED_OPERATOR: '%' is not an AttoLang source operator at offset "+expected);
  count++;
 }
 assert.equal(count,128);
});
test("canonical admitted operators retain source-index adjacency semantics",()=>{
 for(const source of ["/* café */ 7^^3","/* 😀 */ fnc main():int { ^ 42;}"])
  assert.doesNotThrow(()=>rejectRetiredSourceOperators(encode(source),"canonical-i64-v5"));
 for(const source of ["/* 東京 */ 7^3","/* 😀 */ 7^^^3"]){
  const position=source.indexOf("^");
  assert.throws(()=>rejectRetiredSourceOperators(encode(source),"canonical-i64-v5"),
    e=>e.message.endsWith("offset "+encode(source.slice(0,position)).byteLength));
 }
});
