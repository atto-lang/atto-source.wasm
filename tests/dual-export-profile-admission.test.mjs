import test from 'node:test';
import assert from 'node:assert/strict';
import {compileAdmittedCoreGuest} from '../src/guest-admission.mjs';
const enc=new TextEncoder();
const name=s=>[enc.encode(s).length,...enc.encode(s)];
const section=(id,bytes)=>[id,bytes.length,...bytes];
function guest(oldTag,newTag,extra=false){
 const old=oldTag?section(0,[...name('atto.exports.v1'),1,...name('main'),...oldTag]):[];
 const current=newTag?section(0,[...name('atto.visibility.profile.v1'),1,...name('main'),...newTag]):[];
 const bytes=new Uint8Array([0,97,115,109,1,0,0,0,...old,...current,
 ...section(1,[1,0x60,0,1,0x7e]),...section(3,[1,0]),...section(5,[1,1,1,2]),
 ...section(7,[extra?3:2,...name('main'),0,0,...name('memory'),2,0,...(extra?[...name(''),0,0]:[])]),
 ...section(10,[1,4,0,0x42,42,0x0b])]);
 assert.equal(WebAssembly.validate(bytes),true);
 return bytes;
}
test('both metadata profiles independently restrict a real Wasm host entry',()=>{
 assert.equal(compileAdmittedCoreGuest(guest([2,1],[1,2])).admission.entry,'main');
 assert.throws(()=>compileAdmittedCoreGuest(guest([2,2],[1,2])),/EXPORT_PACKAGE_ENTRY_PUBLIC/);
 assert.throws(()=>compileAdmittedCoreGuest(guest([2,1],[2,2])),/EXPORT_PROFILE_ENTRY_DENIED/);
 assert.throws(()=>compileAdmittedCoreGuest(guest([1,1],[1,2])),/EXPORT_DECLARATIVE_ENTRY_KIND_DENIED/);
 assert.throws(()=>compileAdmittedCoreGuest(guest([2,1],[1,1])),/EXPORT_PROFILE_ENTRY_DENIED/);
 assert.throws(()=>compileAdmittedCoreGuest(guest([2,1],[1,2],true)),/unexpected guest exports/);
});
