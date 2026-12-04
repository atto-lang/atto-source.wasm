// Host-only transport for the existing checked LLVM producer. It is not an
// independent Wasm producer, compiler attestation, or a completeness proof.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {restrictedBuildEnvironment} from './restricted-build-environment.mjs';
const LIMIT=4*1024*1024;
const digest=b=>createHash('sha256').update(b).digest('hex');
export function validateIndexUnit(unit) {
  if(typeof unit!=='string'||!unit||Buffer.byteLength(unit,'utf8')>LIMIT||
     /[:\\\u0000-\u001f\u007f-\u009f]/u.test(unit)||
     unit.split('/').some(p=>p===''||p==='.'||p==='..'))
    throw Error('invalid delegated index logical unit');
  // Round-trip prevents silent replacement of lone UTF-16 surrogates.
  if(Buffer.from(unit,'utf8').toString('utf8')!==unit)
    throw Error('invalid delegated index logical unit encoding');
}
export function validateDelegatedIndexFacts(bytes,unit,sourceSha256) {
  validateIndexUnit(unit);
  if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>LIMIT||
     bytes[bytes.length-1]!==10||typeof sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(sourceSha256))
    throw Error('invalid delegated index receipt framing');
  const jsonl=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const lines=jsonl.slice(0,-1).split('\n');
  const rows=lines.map(line=>JSON.parse(line));
  if(!rows.every(r=>r&&typeof r==='object'&&!Array.isArray(r)))
    throw Error('invalid delegated index record');
  const [h,...body]=rows;
  if(h.kind!=='unit'||h.schema!=='atto-index-facts-v1'||
     h.compiler!=='atto-source.llvm'||h.unit!==unit||
     h.source_sha256!==sourceSha256||h.outcome!=='accepted'||h.diagnostic!==null||
     typeof h.compiler_version!=='string'||!h.compiler_version||
     !body.some(r=>r.kind==='function')||
     body.some(r=>r.kind==='unit'||(r.kind==='function'&&r.coverage!=='partial')))
    throw Error('delegated index receipt identity or scope mismatch');
  // The bytes are preserved, not repaired, normalized, relabeled or admitted
  // into an index here. The index consumer must validate full row semantics.
  return {schema:'atto-wasm-delegated-index-v1',producer:'atto-source.llvm',
    executionBackend:'atto-source.wasm',scope:'delegated-partial-facts',
    unit,sourceSha256,factsSha256:digest(bytes),jsonl};
}
export function collectDelegatedIndexFacts({compiler,source,cwd,unit,sourceSha256}){
  validateIndexUnit(unit);
  const r=spawnSync(compiler,['--index-facts-v1',source,unit],{
    cwd,env:restrictedBuildEnvironment(),timeout:30000,maxBuffer:LIMIT,windowsHide:true
  });
  if(r.error||r.signal||r.status!==0||!Buffer.isBuffer(r.stdout))
    throw Error('delegated LLVM index execution failed');
  return validateDelegatedIndexFacts(r.stdout,unit,sourceSha256);
}

const CFG_LIMIT=1024*1024;
export function validateDelegatedIndexCfg(bytes,unit,sourceSha256) {
  validateIndexUnit(unit);
  if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>CFG_LIMIT||
     bytes[bytes.length-1]!==10||typeof sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(sourceSha256))
    throw Error('invalid delegated CFG receipt framing');
  const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const h=JSON.parse(json);
  if(!h||typeof h!=='object'||Array.isArray(h)||h.schema!=='atto-index-scalar-cfg-v1'||
     h.producer!=='atto-source.llvm'||h.scope!=='normal-flow-scalar-ssa'||
     h.unit!==unit||h.source_sha256!==sourceSha256||
     !Array.isArray(h.functions)||h.functions.length<1||h.functions.length>64)
    throw Error('delegated CFG receipt identity or scope mismatch');
  // This is transport only. Full typed CFG validation and proof remain
  // the consumer's responsibility; do not treat this envelope as a certificate.
  return {schema:'atto-wasm-delegated-cfg-v1',producer:'atto-source.llvm',
    executionBackend:'atto-source.wasm',scope:'delegated-normal-flow-scalar-ssa',
    unit,sourceSha256,cfgSha256:digest(bytes),json};
}
export function collectDelegatedIndexCfg({compiler,source,cwd,unit,sourceSha256}) {
  validateIndexUnit(unit);
  const r=spawnSync(compiler,['--index-cfg-v1',source,unit],{
    cwd,env:restrictedBuildEnvironment(),timeout:30000,maxBuffer:CFG_LIMIT,windowsHide:true
  });
  if(r.error||r.signal||r.status!==0||!Buffer.isBuffer(r.stdout))
    throw Error('delegated LLVM CFG execution failed');
  return validateDelegatedIndexCfg(r.stdout,unit,sourceSha256);
}
