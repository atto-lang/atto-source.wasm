import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {validateDelegatedIndexCfg,validateDelegatedIndexFacts} from '../scripts/delegated-index-v1.mjs';
const unit='logical/日本😀', digest='a'.repeat(64);
const cfg={schema:'atto-index-scalar-cfg-v1',producer:'atto-source.llvm',scope:'normal-flow-scalar-ssa',unit,source_sha256:digest,functions:[{}]};
const encode=x=>Buffer.from(JSON.stringify(x)+'\n');
const raw=encode(cfg);
test('CFG transport preserves exact bytes, digest and scope without claiming typed admission',()=>{
 const r=validateDelegatedIndexCfg(raw,unit,digest);
 assert.equal(r.json,raw.toString('utf8'));
 assert.equal(r.cfgSha256,createHash('sha256').update(raw).digest('hex'));
 assert.equal(r.scope,'delegated-normal-flow-scalar-ssa');
 assert.equal(r.producer,'atto-source.llvm');
 assert.equal(r.executionBackend,'atto-source.wasm');
});
test('CFG transport rejects framing, UTF-8, identity and budget mutations',()=>{
 const bad=[Buffer.alloc(0),raw.subarray(0,-1),Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),raw]),Buffer.from([0xff,10]),Buffer.alloc(1048577,10),raw.toString(),encode(null),encode([]),encode({...cfg,functions:[]}),encode({...cfg,functions:Array(65).fill({})}),encode({...cfg,unit:'other'}),encode({...cfg,source_sha256:'b'.repeat(64)}),encode({...cfg,scope:'full'}),encode({...cfg,producer:'atto-source.wasm'}),encode({...cfg,schema:'other'}),Buffer.concat([raw,raw])];
 for(const value of bad)assert.throws(()=>validateDelegatedIndexCfg(value,unit,digest));
 for(const value of [[digest],new String(digest),null,undefined,42,digest.toUpperCase()])assert.throws(()=>validateDelegatedIndexCfg(raw,unit,value));
 for(const value of ['a/../b','a//b','a\\b','a\u0000b','\ud800'])assert.throws(()=>validateDelegatedIndexCfg(raw,value,digest));
});
test('facts transport also requires a primitive lowercase digest',()=>{
 const h={kind:'unit',schema:'atto-index-facts-v1',compiler:'atto-source.llvm',unit,source_sha256:digest,outcome:'accepted',diagnostic:null,compiler_version:'test'};
 const bytes=Buffer.from(JSON.stringify(h)+'\n'+JSON.stringify({kind:'function',coverage:'partial'})+'\n');
 assert.equal(validateDelegatedIndexFacts(bytes,unit,digest).sourceSha256,digest);
 for(const value of [[digest],new String(digest),null,42])assert.throws(()=>validateDelegatedIndexFacts(bytes,unit,value));
});
