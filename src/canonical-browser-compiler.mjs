/** ABI v2 bridge for oreslang-source.rs/browser. Wasm + typed-IR ESM targets. */
import {invalidSourceUtf16Offset} from "./source-unicode-identifiers.mjs";
export const COMPILER_ABI = 2;
const MAX_GUEST_BYTES = 1 << 20;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function errorString(memory, address) {
  const bytes = new Uint8Array(memory.buffer);
  let end = address;
  while (end < bytes.length && end < address + 512 && bytes[end]) end++;
  return decoder.decode(bytes.subarray(address, end));
}

/** Refuse compiler bytes that differ from the vendored, receipted artifact. */
export async function verifyCompilerBytes(bytes, expectedSha256, expectedLength) {
  if (bytes.byteLength !== expectedLength) throw new Error('Compiler integrity check failed (size)');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  if (hex !== expectedSha256) throw new Error('Compiler integrity check failed (sha256)');
}

export async function createCompiler(compilerBytes) {
  if (!WebAssembly.validate(compilerBytes)) throw new Error('Compiler is not valid WebAssembly');
  const { instance } = await WebAssembly.instantiate(compilerBytes, {});
  const api = instance.exports;
  if (!api.memory || typeof api.compile !== 'function' || typeof api.abi_version !== 'function' || api.abi_version() !== COMPILER_ABI) {
    throw new Error('Compiler ABI mismatch');
  }
  const capacity = api.input_capacity();
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 65536) throw new Error('Invalid compiler source capacity');
  // A trap inside the compiler leaves its internal state undefined, so an
  // instance that trapped once is never used again.
  let poisoned = null;
  return {
    // Additive ABI: the Rust-hosted compiler produces the same checked
    // source facts as native attoc. Do not relabel its producer as Wasm.
    async indexFacts(source,unit) {
      if (typeof api.compile_index_facts_v1 !== 'function')
        throw new Error('E_INDEX_UNSUPPORTED: compiler lacks checked index ABI');
      if (poisoned) throw new Error('Compiler instance unusable after an internal fault');
      if (typeof source !== 'string'||typeof unit !== 'string') throw new TypeError('source and unit must be strings');
      const deny=message=>({ok:false,diagnostics:[{line:1,column:1,message}]});
      if (!unit||/[:\\\u0000-\u001f\u007f-\u009f]/u.test(unit)||
          unit.split('/').some(p=>p===''||p==='.'||p==='..')||invalidSourceUtf16Offset(unit)!==-1)
        return deny('E_INDEX_UNIT_ID: invalid logical unit');
      if (invalidSourceUtf16Offset(source)!==-1||source.startsWith('\uFEFF')||source.includes('\0'))
        return deny('E_INDEX_SOURCE: malformed source identity');
      if(source.length+unit.length>capacity) return deny('E_SOURCE_LIMIT: combined index input exceeds capacity');
      const a=encoder.encode(source),b=encoder.encode(unit),size=a.length+b.length;
      if(size>capacity) return deny('E_SOURCE_LIMIT: combined index input exceeds capacity');
      const ptr=api.input_ptr();
      if(!Number.isInteger(ptr)||ptr<0||ptr+size>api.memory.buffer.byteLength)
        throw new Error('Compiler index input memory bounds violated');
      new Uint8Array(api.memory.buffer,ptr,a.length).set(a);
      new Uint8Array(api.memory.buffer,ptr+a.length,b.length).set(b);
      let status;
      try { status=api.compile_index_facts_v1(a.length,b.length); }
      catch(error){poisoned=error.message||'index trap';throw new Error('Compiler internal fault: '+poisoned);}
      const fault=message=>{poisoned=message;throw new Error(message);};
      if(status!==0){
        if(status!==1||api.result_length()!==0) fault('Compiler index ABI published invalid failure result');
        return {ok:false,diagnostics:[{line:api.error_line_number(),column:api.error_column_number(),
          message:errorString(api.memory,api.error_ptr())||'E_COMPILER: unspecified index diagnostic'}]};
      }
      const length=api.result_length(),outPtr=api.result_ptr();
      if(!Number.isInteger(length)||length<1||length>MAX_GUEST_BYTES||
         !Number.isInteger(outPtr)||outPtr<0||outPtr+length>api.memory.buffer.byteLength)
        fault('Compiler index output memory bounds violated');
      // Snapshot before the first await. Another compile on this instance
      // may reuse the shared memory while hashing the returned bytes.
      const bytes=new Uint8Array(api.memory.buffer,outPtr,length).slice();
      let jsonl,rows;
      try {
        jsonl=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
        if(!jsonl.endsWith('\n')) fault('Compiler index framing violation');
        rows=jsonl.slice(0,-1).split('\n').map(line=>JSON.parse(line));
      }catch(error){fault('Compiler index malformed receipt: '+error.message);}
      const h=rows[0],body=rows.slice(1);
      if(!h||h.kind!=='unit'||h.schema!=='atto-index-facts-v1'||h.compiler!=='atto-source.rs'||
         h.unit!==unit||h.outcome!=='accepted'||h.diagnostic!==null||
         typeof h.compiler_version!=='string'||!h.compiler_version||
         body.some(r=>!r||typeof r!=='object'||Array.isArray(r)||r.kind==='unit')||
         !body.some(r=>r.kind==='function')) fault('Compiler index identity or scope mismatch');
      const hex=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
      const [sourceSha256,factsSha256]=await Promise.all([hex(a),hex(bytes)]);
      if(h.source_sha256!==sourceSha256) fault('Compiler index source digest mismatch');
      return {ok:true,jsonl,sourceSha256,factsSha256,producer:'atto-source.rs',
        executionBackend:'atto-source.wasm',scope:'rust-browser-compiler-facts',diagnostics:[]};
    },
    // Opt-in ATP1 direct-import project ABI. The caller supplies a closed
    // logical file map; no filesystem/network lookup or source concatenation.
    // Direct remains the default. Transitive direct-function graph linking is
    // explicit; neither profile supports arbitrary module/class compilation.
    compileProject(files, entry = 0, profile = 'direct') {
      if (poisoned) throw new Error('Compiler instance unusable after an internal fault');
      if (profile !== 'direct' && profile !== 'transitive')
        throw new TypeError('unsupported project compilation profile');
      const compile = profile === 'transitive' ? api.compile_project_transitive_v1 : api.compile_project_v1;
      if (typeof compile !== 'function' || (profile === 'transitive' && typeof api.project_error_file_v1 !== 'function'))
        throw new Error('E_PROJECT_UNSUPPORTED: compiler lacks requested ATP1 project ABI');
      const deny = message => ({ok:false,diagnostics:[{line:1,column:1,message}]});
      // Fixed, indexed own-data snapshot: do not invoke caller iterators
      // or accessors, and never allow them to change the record count.
      // This is input framing, not a sandbox for hostile JavaScript Proxies.
      const data = (object,key) => {
        const d=Object.getOwnPropertyDescriptor(object,key);
        return d&&Object.hasOwn(d,'value')?d.value:undefined;
      };
      const count=Array.isArray(files)?data(files,'length'):undefined;
      if (!Number.isInteger(count) || count < 1 || count > 16 ||
          !Number.isInteger(entry) || entry < 0 || entry >= count)
        return deny('E_PROJECT_FORMAT: invalid project records or entry');
      const records = [], seen = new Set();
      let size = 8;
      for (let i=0;i<count;i++) {
        const pair=data(files,String(i));
        if (!Array.isArray(pair) || data(pair,'length') !== 2)
          return deny('E_PROJECT_FORMAT: expected path/source pairs');
        const name=data(pair,'0'), source=data(pair,'1');
        if(typeof name!=='string'||typeof source!=='string')
          return deny('E_PROJECT_FORMAT: expected own data path/source pairs');
        if (name.length < 6 || name.length > 256 || !name.endsWith('.atto') ||
            name.split('/').some(p => !p || p === '.' || p === '..' || /[^A-Za-z0-9_.-]/.test(p)) ||
            name.split('/').at(-1).length <= 5)
          return deny('E_IMPORT_PATH: invalid canonical project file path');
        if (seen.has(name)) return deny('E_DUPLICATE: duplicate project file path');
        seen.add(name);
        if (source.length > capacity - size - 6 - name.length)
          return deny('E_SOURCE_LIMIT: project request exceeds input capacity');
        if (invalidSourceUtf16Offset(source) !== -1)
          return deny('E_SOURCE_UTF16: malformed project source');
        const p = encoder.encode(name), s = encoder.encode(source);
        size += 6 + p.length + s.length;
        if (size > capacity) return deny('E_SOURCE_LIMIT: project request exceeds input capacity');
        records.push([p,s]);
      }
      const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
      bytes.set([65,84,80,49]);
      view.setUint16(4, records.length, true);
      view.setUint16(6, entry, true);
      let offset = 8;
      for (const [p,s] of records) {
        view.setUint16(offset,p.length,true); view.setUint32(offset+2,s.length,true);
        offset += 6; bytes.set(p,offset); offset += p.length;
        bytes.set(s,offset); offset += s.length;
      }
      const fault = message => { poisoned=message; throw new Error(message); };
      try {
        const pointer = api.input_ptr();
        if (!Number.isInteger(pointer) || pointer < 0 || pointer+size > api.memory.buffer.byteLength)
          fault('Compiler project input memory bounds violated');
        new Uint8Array(api.memory.buffer,pointer,size).set(bytes);
        const status=compile(size);
        if (status !== 0) {
          if (status !== 1 || api.result_length() !== 0)
            fault('Compiler project ABI published invalid failure result');
          const line=api.error_line_number(),column=api.error_column_number(),ptr=api.error_ptr();
          if (!Number.isInteger(line)||line<1||!Number.isInteger(column)||column<1||
              !Number.isInteger(ptr)||ptr<0||ptr+512>api.memory.buffer.byteLength)
            fault('Compiler project diagnostic bounds violated');
          const diagnosticBytes=new Uint8Array(api.memory.buffer,ptr,512);
          const end=diagnosticBytes.indexOf(0);
          if(end<=0)fault('Compiler project diagnostic framing violated');
          const message=decoder.decode(diagnosticBytes.subarray(0,end));
          const diagnostic={line,column,message};
          if(profile==='transitive'){
            const ordinal=api.project_error_file_v1();
            if(!Number.isInteger(ordinal)||ordinal<0||ordinal>records.length)
              fault('Compiler project diagnostic ordinal out of bounds');
            if(ordinal!==0)diagnostic.fileIndex=ordinal-1;
          }
          return {ok:false,diagnostics:[diagnostic]};
        }
        if(profile==='transitive'&&api.project_error_file_v1()!==0)
          fault('Compiler project ABI retained diagnostic on success');
        const length=api.result_length(), outPtr=api.result_ptr();
        if (!Number.isInteger(length) || length<8 || length>MAX_GUEST_BYTES ||
            !Number.isInteger(outPtr) || outPtr<0 || outPtr+length>api.memory.buffer.byteLength)
          fault('Compiler project output memory bounds violated');
        const wasm=new Uint8Array(api.memory.buffer,outPtr,length).slice();
        if (!WebAssembly.validate(wasm)) fault('Compiler emitted invalid project WebAssembly');
        return {ok:true,wasm,diagnostics:[]};
      }catch(error){
        if(poisoned)throw error;
        fault('Compiler internal project fault: '+String(error?.message??error));
      }
    },
    compile(source, target = 'wasm', verification = 'ordinary') {
      if (!['ordinary','strict','counted-ready-v1','explicit-rebinding','typed-recovery-v1'].includes(verification)) throw new TypeError('unsupported verification profile');
      if (verification === 'typed-recovery-v1' && (target !== 'wasm' || typeof api.compile_typed_recovery_browser_v1 !== 'function'))
        throw new Error('E_TYPED_RECOVERY_UNSUPPORTED: compiler lacks closed typed recovery browser ABI');
      if (verification === 'explicit-rebinding' && (target !== 'wasm' || typeof api.compile_explicit_rebinding !== 'function'))
        throw new Error('E_EXPLICIT_REBIND_UNSUPPORTED: compiler lacks explicit binding Wasm ABI');
      if (verification === 'strict' && (target !== 'wasm' || typeof api.compile_strict_i64 !== 'function'))
        throw new Error('E_VERIFY_UNSUPPORTED: compiler lacks strict i64 Wasm ABI');
      if (verification === 'counted-ready-v1' && (target !== 'wasm' || typeof api.compile_counted_ready_v1 !== 'function'))
        throw new Error('E_COUNTED_READY_UNSUPPORTED: compiler lacks explicit counted-ready Wasm ABI');
      if (!['wasm', 'javascript'].includes(target)) throw new TypeError('unsupported compiler target');
      if (target === 'javascript' && typeof api.compile_js !== 'function') throw new Error('Compiler has no JavaScript emitter');
      if (poisoned) throw new Error(`Compiler instance unusable after an internal fault (${poisoned})`);
      if (typeof source !== 'string') throw new TypeError('source must be a string');
      // UTF-8 encoding replaces lone surrogates with U+FFFD; reject instead
      // so the exact input is never silently changed before compilation.
      if (source.length > capacity)
        return { ok: false, diagnostics: [{ line: 1, column: 1, message: `E_SOURCE_LIMIT: source exceeds ${capacity} UTF-8 bytes` }] };
      const invalid = invalidSourceUtf16Offset(source);
      if (invalid !== -1)
        return { ok: false, diagnostics: [{ line: 1, column: 1, message: `E_SOURCE_UTF16: malformed UTF-16 at code-unit offset ${invalid}` }] };
      const bytes = encoder.encode(source);
      if (bytes.length > capacity) {
        return { ok: false, diagnostics: [{ line: 1, column: 1, message: `E_SOURCE_LIMIT: source exceeds ${capacity} UTF-8 bytes` }] };
      }
      const pointer = api.input_ptr();
      if (pointer < 0 || pointer + bytes.length >= api.memory.buffer.byteLength) throw new Error('Compiler input memory bounds violated');
      new Uint8Array(api.memory.buffer, pointer, bytes.length).set(bytes);
      let status;
      try { status = (verification === 'typed-recovery-v1' ? api.compile_typed_recovery_browser_v1 : verification === 'explicit-rebinding' ? api.compile_explicit_rebinding : verification === 'strict' ? api.compile_strict_i64 : verification === 'counted-ready-v1' ? api.compile_counted_ready_v1 : target === 'javascript' ? api.compile_js : api.compile)(bytes.length); }
      catch (error) { poisoned = error.message; throw new Error(`Compiler internal fault: ${error.message}`); }
      if (status !== 0) {
        const diagnostic = {
          line: api.error_line_number(),
          column: api.error_column_number(),
          message: errorString(api.memory, api.error_ptr()) || 'E_COMPILER: unspecified compilation error'
        };
        if (api.result_length() !== 0) throw new Error('Compiler published artifact on error');
        return { ok: false, diagnostics: [diagnostic] };
      }
      const length = api.result_length();
      const outPtr = api.result_ptr();
      if (length < 8 || length > MAX_GUEST_BYTES || outPtr < 0 || outPtr + length > api.memory.buffer.byteLength) {
        throw new Error('Compiler output memory bounds violated');
      }
      const wasm = new Uint8Array(api.memory.buffer, outPtr, length).slice();
      if (target === 'javascript') return { ok: true, esm: decoder.decode(wasm), diagnostics: [] };
      if (!WebAssembly.validate(wasm)) throw new Error('Compiler emitted invalid WebAssembly');
      return { ok: true, wasm, diagnostics: [] };
    }
  };
}