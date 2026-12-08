import test from 'node:test';
import assert from 'node:assert/strict';
import {selectDeliveryCompiler} from '../scripts/attoxp-delivery-compiler.mjs';
test('dedicated compiler evidence is atomic and never falls back on partial configuration',()=>{
 const pin='a'.repeat(64);
 const generic={ORESLANG_LLVM_COMPILER:'/generic',ORESLANG_LLVM_COMPILER_SHA256:pin};
 let count=0;
 for(const a of [undefined,'','relative','/dedicated'])for(const b of [undefined,'','A'.repeat(64),pin])for(const g of [false,true]){
  const env={...(g?generic:{})};
  if(a!==undefined)env.ATTOXP_DELIVERY_LLVM_COMPILER=a;
  if(b!==undefined)env.ATTOXP_DELIVERY_LLVM_COMPILER_SHA256=b;
  const expected=a===undefined&&b===undefined?g:a==='/dedicated'&&b===pin;
  if(expected)assert.deepEqual(selectDeliveryCompiler(env),{compiler:a==='/dedicated'?'/dedicated':'/generic',compilerSha256:pin});
  else assert.throws(()=>selectDeliveryCompiler(env),/compiler evidence/);
  count++;
 }
 assert.equal(count,32);
});
