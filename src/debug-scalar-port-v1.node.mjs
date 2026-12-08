// Trusted Node host boundary, not a guest import registry or worker policy.
import {createHash} from 'node:crypto';
import {require_debug_import_signature_v1} from './debug-import-signature-v1.mjs';
const MAX_BYTES = 1 << 20;
const MIN = -(1n << 63n), MAX = (1n << 63n) - 1n;
const coord = n => Number.isInteger(n) && n > 0 && n <= 0xffffffff;
function snapshot_sites(sites) {
  if (!Array.isArray(sites) || sites.length < 1 || sites.length > 32) throw new TypeError('DBG_SITE_TABLE');
  return Array.from(sites, s => {
    if (!s || typeof s !== 'object') throw new TypeError('DBG_SITE_TABLE');
    // Metadata and digest must be approved together by the trusted host.
    const {path,line,column,kind,expression} = s;
    if (typeof path !== 'string' || path.length < 1 || path.length > 127 ||
        path.split('/').some(p=>!p || p==='.' || p==='..' || /[^A-Za-z0-9_.-]/.test(p)) ||
        !coord(line) || !coord(column) || ![1,2,3].includes(kind) ||
        typeof expression !== 'string' || expression.length > 511 || /[^\x20-\x7e]/.test(expression) ||
        (kind===3 ? expression!=='' : expression==='')) throw new TypeError('DBG_SITE_TABLE');
    return Object.freeze({path,line,column,kind,expression});
  });
}
// One approved module instance, one immutable site snapshot, one queue.
// Only the host receives the returned control object. No guest memory is read.
// A digest identifies bytes; it does not independently authenticate approval.
export function instantiate_debug_scalar_v1(bytes, approved_sha256, approved_grant_sha256, sites, capacity, authorized) {
  if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) ||
      bytes.byteLength<8 || bytes.byteLength>MAX_BYTES ||
      typeof approved_sha256!=='string' || !/^[0-9a-f]{64}$/.test(approved_sha256) ||
      typeof approved_grant_sha256!=='string' || !/^[0-9a-f]{64}$/.test(approved_grant_sha256) ||
      !Number.isInteger(capacity) || capacity<1 || capacity>256 || typeof authorized!=='boolean')
    throw new TypeError('DBG_ARTIFACT_GRANT');
  const snapshot = new Uint8Array(bytes);
  if (createHash('sha256').update(snapshot).digest('hex')!==approved_sha256) throw new TypeError('DBG_ARTIFACT_DIGEST');
  const metadata = snapshot_sites(sites);
  const grant = JSON.stringify(['atto-debug-scalar-port-v1',approved_sha256,capacity,authorized,
    metadata.map(s=>[s.path,s.line,s.column,s.kind,s.expression])]);
  if (createHash('sha256').update(grant,'utf8').digest('hex')!==approved_grant_sha256)
    throw new TypeError('DBG_METADATA_GRANT');
  // No imported memory, tables, arbitrary JS callbacks or additional imports.
  const module = new WebAssembly.Module(snapshot);
  const imports = WebAssembly.Module.imports(module);
  if (imports.length!==1 || imports[0].module!=='env' || imports[0].name!=='debug_emit' || imports[0].kind!=='function')
    throw new TypeError('DBG_IMPORT_SURFACE');
  require_debug_import_signature_v1(snapshot);
  const payload = new BigUint64Array(capacity), indices = new Uint32Array(capacity), tags = new Uint8Array(capacity);
  let head=0, size=0, closed=false;
  function debug_emit(site,kind,bits) {
    if (closed || !authorized || size===capacity) return;
    if (!Number.isInteger(site) || site<0 || site>=metadata.length ||
        !Number.isInteger(kind) || kind!==metadata[site].kind ||
        typeof bits!=='bigint' || bits<MIN || bits>MAX ||
        (kind===2 && bits!==0n && bits!==1n) || (kind===3 && bits!==0n)) return;
    const i=(head+size)%capacity;
    payload[i]=BigInt.asUintN(64,bits); indices[i]=site; tags[i]=kind; ++size;
  }
  function poll() {
    if (closed || !size) return null;
    const site=indices[head], kind=tags[head], bits=payload[head];
    // Copy scalar and metadata fields, not any guest object or backing store.
    const result=Object.freeze({image:approved_sha256,site,kind,bits,...metadata[site]});
    payload[head]=0n; indices[head]=0; tags[head]=0;
    head=(head+1)%capacity; --size;
    return result;
  }
  function close() {
    closed=true; payload.fill(0n); indices.fill(0); tags.fill(0);
    metadata.fill(null); head=0; size=0;
  }
  let instance;
  try { instance=new WebAssembly.Instance(module,{env:{debug_emit}}); }
  catch (e) { close(); throw e; }
  return Object.freeze({exports:instance.exports,poll,close});
}
