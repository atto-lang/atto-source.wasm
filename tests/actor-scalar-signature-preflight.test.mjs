import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {verifyActorScalarHeaders as verify} from '../scripts/actor-scalar-signature-preflight.mjs';
const a='namespace billing; declare pub actor Worker implements Api;';
const c='namespace billing; define pub contract Api for actor as mtd ping(int mut x,bool y): int; end';
const m='namespace billing; pub mtd (Worker self) ping(int mut a,bool b): int { return true; }';
test('metadata only, exact type/mutability/order, malformed headers separately rejected',()=>{
  assert.equal(verify(a,c,m),'accept_metadata_only');
  assert.equal(verify(a,c,m.replace('int mut a','int a')),'reject');
  assert.equal(verify(a,c,m.replace('int mut a,bool b','bool b,int mut a')),'reject');
  for(const bad of [m.replace('Worker self','Other self'),m.replace('namespace billing','namespace other'),
    m.replace('int mut a','take! int a'),m.replace('bool b','bool a'),m.replace('pub mtd','private mtd'),
    m+' extra',m.slice(0,-1),m+' /*',m+' // \u202e',m+' '.repeat(65536)])assert.throws(()=>verify(a,c,bad));
  assert.throws(()=>verify(a.replace('declare pub','define pub'),c,m));
  assert.throws(()=>verify(a,c.replace('contract Api','contract Other'),m));
});
test('independent exhaustive finite ordered shapes',()=>{
  const types=['int','bool','int mut','bool mut'],shapes=[];
  for(const ret of ['int','bool','void']){
    shapes.push({params:[],ret});
    for(const x of types){shapes.push({params:[x],ret});for(const y of types)shapes.push({params:[x,y],ret});}
  }
  const format=p=>p.map((x,i)=>x+' p'+i).join(',');
  let accepted=0,rejected=0;
  for(const x of shapes)for(const y of shapes){
    const contract='namespace billing; define pub contract Api for actor as mtd ping('+format(x.params)+'): '+x.ret+'; end';
    const method='namespace billing; pub mtd (Worker self) ping('+format(y.params)+'): '+y.ret+' { return; }';
    const same=x.ret===y.ret&&x.params.length===y.params.length&&x.params.every((v,i)=>v===y.params[i]);
    assert.equal(verify(a,contract,method),same?'accept_metadata_only':'reject');
    if(same)accepted++;else rejected++;
  }
  assert.equal(accepted,63);assert.equal(rejected,3906);
});
test('exact shared JSONL corpus', {skip:!process.env.ATTO_ACTOR_SIGNATURE_CORPUS},()=>{
  const path=process.env.ATTO_ACTOR_SIGNATURE_CORPUS;
  assert.ok(fs.statSync(path).size<=16*1024*1024);
  const bytes=fs.readFileSync(path),digest=createHash('sha256').update(bytes).digest('hex');
  assert.equal(digest,process.env.ATTO_ACTOR_SIGNATURE_SHA256);
  const input=new TextDecoder('utf-8',{fatal:true}).decode(bytes);assert.ok(input.endsWith('\n'));
  const rows=input.slice(0,-1).split('\n').map(JSON.parse);assert.equal(rows.length,3969);
  let accepted=0,rejected=0;
  for(const [i,row] of rows.entries()){
    assert.equal(row.id,'scalar-signature-'+String(Math.floor(i/63)).padStart(2,'0')+'-'+String(i%63).padStart(2,'0'));
    assert.equal(row.stage,'static_signature');assert.equal(row.bodyCertified,false);assert.equal(row.runtimeAuthority,false);
    assert.deepEqual(Object.keys(row.sourceUnits).sort(),['src/actor.atto','src/contract.atto','src/method.atto']);
    const got=verify(row.sourceUnits['src/actor.atto'],row.sourceUnits['src/contract.atto'],row.sourceUnits['src/method.atto']);
    assert.equal(got,row.expect,row.id);if(got==='accept_metadata_only')accepted++;else rejected++;
  }
  assert.equal(accepted,63);assert.equal(rejected,3906);
  console.log('WASM_ACTOR_SHARED_CORPUS sha256='+digest+' cases=3969 accepted=63 rejected=3906 scope=host_preflight_only');
});
