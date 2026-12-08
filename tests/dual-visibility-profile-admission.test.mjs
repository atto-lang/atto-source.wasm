import test from 'node:test';
import assert from 'node:assert/strict';
import {compileAdmittedCoreGuest} from '../src/guest-admission.mjs';
const enc=new TextEncoder();
const name=s=>[enc.encode(s).length,...enc.encode(s)];
const section=(id,body)=>[id,body.length,...body];
function guest(legacy,profile){
 const custom=[];
 if(legacy)custom.push(...section(0,[...name('atto.exports.v1'),1,...name('main'),...legacy]));
 if(profile)custom.push(...section(0,[...name('atto.visibility.profile.v1'),1,...name('main'),...profile]));
 const b=new Uint8Array([0,97,115,109,1,0,0,0,...custom,
 ...section(1,[1,0x60,0,1,0x7e]),...section(3,[1,0]),...section(5,[1,1,1,2]),
 ...section(7,[2,...name('main'),0,0,...name('memory'),2,0]),...section(10,[1,4,0,0x42,42,0x0b])]);
 assert.equal(WebAssembly.validate(b),true);return b;
}
test('both visibility wire profiles independently restrict the real scalar entry',()=>{
 let accepted=0,rejected=0;
 for(const legacy of [null,[2,1],[2,2],[1,1],[3,1],[4,1],[0,1]])
 for(const profile of [null,[1,2],[2,2],[1,1],[1,3],[1,0]]){
  const b=guest(legacy,profile);
  const ok=(!legacy||legacy[0]===2&&legacy[1]===1)&&(!profile||profile[0]===1&&profile[1]===2);
  if(ok){assert.equal(compileAdmittedCoreGuest(b).admission.entry,'main');accepted++;}
  else{assert.throws(()=>compileAdmittedCoreGuest(b),/EXPORT_/);rejected++;}
 }
 assert.equal(accepted,4);assert.equal(rejected,38);
});
