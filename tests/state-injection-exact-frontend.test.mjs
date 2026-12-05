import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {assertStateInjectionFrontendRejection as check,STATE_INJECTION_CASES} from '../scripts/verify-real-compiler.mjs';
import {compileOresToWasm,readBoundedRegularFile} from '../scripts/compile-ores.mjs';
const diagnostic='oreslang-llvmc: STATE_INJECTION_UNSUPPORTED: @Inject requires native typed region and borrow lowering at byte 0';
const file='deny-state-injection-injected.ores';
const front=stderr=>({status:1,signal:null,stdout:'',stderr});
test('state injection rejection binds one exact diagnostic to the expected source basename',()=>{
 assert.equal(check(front(diagnostic+' [file: '+file+']\n'),'Inject',file),true);
 assert.equal(check(front(diagnostic+'\n'),'Inject'),true);
 for(const stderr of [diagnostic,diagnostic+' [file: other.ores]',diagnostic+' [file: '+file+']\nextra',
   diagnostic.replace('@Inject','@StateBacked')+' [file: '+file+']',
   diagnostic.replace('byte 0','byte -1')+' [file: '+file+']',
   diagnostic+' [file: '+file+'] [module: fake]',diagnostic+' [file: '+file+']\n\n'])
   assert.throws(()=>check(front(stderr),'Inject',file),/matching native compiler-owned/);
 for(const patch of [{status:0},{status:124},{signal:'SIGTERM'},{stdout:'partial IR'},{error:new Error('spawn')}])
   assert.throws(()=>check({...front(diagnostic+' [file: '+file+']'),...patch},'Inject',file));
 for(const filename of ['../x.ores','x.ores]\nextra','x.txt',''])assert.throws(()=>check(front(diagnostic),'Inject',filename));
 assert.throws(()=>check(front(diagnostic),'Unknown',file));
});
test('actual pinned LLVM rejects all seven exact injection fixtures, no artifact output',{
 skip:process.env.ATTO_STATE_INJECTION_REQUIRED!=='1',timeout:120000
},async()=>{
 const compiler=process.env.ORESLANG_LLVM_COMPILER,digest=process.env.ORESLANG_LLVM_COMPILER_SHA256;
 assert.ok(compiler&&isAbsolute(compiler));assert.match(digest??'',/^[a-f0-9]{64}$/);
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const bytes=(await readBoundedRegularFile(compiler,256*1024*1024)).bytes;assert.equal(sha(bytes),digest);
 const root=await mkdtemp(join(tmpdir(),'atto-injection-'));
 try{
   const pinned=join(root,'compiler-exact');await writeFile(pinned,bytes,{flag:'wx',mode:0o500});
   for(const [name,annotation,body] of STATE_INJECTION_CASES){
     const filename='deny-state-injection-'+name+'.ores',source=join(root,filename);
     await writeFile(source,body,{flag:'wx',mode:0o400});
     const r=spawnSync(pinned,['--target=wasm32',source],{encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});
     check(r,annotation,filename);
     assert.equal(sha(await readFile(source)),sha(body));
     const output=join(root,name+'.wasm'),before=(await readdir(root)).sort();
     await assert.rejects(()=>compileOresToWasm({compiler:pinned,compilerSha256:digest,source,output,environment:'browser',publication:'atomic'}),e=>{
       check(e,annotation,'source.ores');return true;
     });
     assert.deepEqual((await readdir(root)).sort(),before);
   }
   assert.equal(STATE_INJECTION_CASES.length,7);
   assert.equal(sha(await readFile(pinned)),digest);
   console.log('STATE_INJECTION_EXACT_DENIAL_PASS cases=7 direct=7 bridge=7');
 }finally{await rm(root,{recursive:true,force:true});}
});
