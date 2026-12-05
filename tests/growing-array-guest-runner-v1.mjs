import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createGrowingArrayGuestRunner} from '../src/growing-array-guest-runner-v1.mjs';
const [guestFile,legacyFile,trapFile]=process.argv.slice(2);
const load=p=>new WebAssembly.Module(fs.readFileSync(p));
const guest=load(guestFile),legacy=load(legacyFile),trap=load(trapFile);
const runner=createGrowingArrayGuestRunner();
let runs=0,success=0,indexErrors=0,budgetErrors=0;
for(let budget=8;budget<=248;budget++)for(const index of [-1n,0n,1n,4294967296n]){
 for(let repeat=0;repeat<2;repeat++){
  const r=runner.run(guest,budget,index);
  const status=budget<56?12:index<0n||index>=3n?10:0;
  assert.equal(r.status,status);
  assert.deepEqual(r.lines,status===0?[index===0n?'-9223372036854775808':'7','7']:[]);
  assert.deepEqual(runner.snapshot(),[0n,0n]);assert.equal(runner.backingBytes(),65536);
  runs++;if(status===0)success++;else if(status===10)indexErrors++;else budgetErrors++;
 }
}
assert.equal(runner.run(legacy,56),null);
assert.equal(runner.run(guest,249),null);assert.equal(runner.run(guest,7),null);
assert.equal(runner.run(guest,56,1n<<63n),null);
const constrained=createGrowingArrayGuestRunner(55);assert.equal(constrained.run(guest,56),null);assert.deepEqual(constrained.snapshot(),[0n,0n]);
for(let i=0;i<64;i++){
 assert.throws(()=>runner.run(trap,56),WebAssembly.RuntimeError);
 assert.deepEqual(runner.snapshot(),[0n,0n]);
 assert.deepEqual(runner.run(guest,56,0n),{status:0,lines:['-9223372036854775808','7']});
}
runner.close();assert.equal(runner.run(guest,56),null);assert.deepEqual(runner.snapshot(),[0n,0n]);
assert.deepEqual({runs,success,indexErrors,budgetErrors},{runs:1928,success:772,indexErrors:772,budgetErrors:384});
console.log('GUEST_RUNNER_PASS runs=1928 success=772 index_errors=772 budget_errors=384 trap_reuses=64');
