import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../core/perf_policy.atto',import.meta.url),'utf8');
const executable=src.replace(/\/\/[^\n]*/g,'');
const body=(start,stop)=>executable.split('pub fnc '+start)[1]?.split('pub fnc '+stop)[0]??'';
test('pure source contains the five required independently owned core functions',()=>{
 assert.match(executable,/define module core as/);
 for(const name of ['perf_valid_probe','perf_should_sample','perf_duration_ns','perf_can_record','perf_next_dropped'])
  assert.match(executable,new RegExp('pub fnc '+name+'\\('));
});
test('core admission has no runtime clocks, imports, heap, I/O or eval',()=>{
 assert.doesNotMatch(executable,/process\.|stdio\.|import |malloc|new Array|\bnew\b|eval\(|spawn|await |thread/);
});
// Static source contract only; actual compiled behavior is covered by the 53-vector guest lane.
function assertSamplingContract(sample) {
 assert.match(sample,/^\(int sample_key, int every_n\): bool\s*\{\s*if sample_key < 0 \|\| every_n < 1 \|\| every_n > 65536; do\s*return false;\s*fi\s*return Integer\.rem\(sample_key, \(every_n > 0 \? every_n : 1\)\) == 0;\s*\}\s*$/);
 assert.doesNotMatch(sample,/%/);
}
test('sampling rejects invalid inputs before guarded remainder and never uses reserved percent',()=>{
 assertSamplingContract(body('perf_should_sample','perf_duration_ns'));
});
test('sampling source contract rejects guard and divisor regressions',()=>{
 const sample=body('perf_should_sample','perf_duration_ns');
 for(const [before,after] of [
  ['sample_key < 0 || ',''],
  ['every_n < 1','every_n < 0'],
  ['every_n > 65536','every_n > 65537'],
  ['return false;','return true;'],
  ['(every_n > 0 ? every_n : 1)','every_n'],
  ['(every_n > 0 ? every_n : 1)','(every_n > 0 ? every_n : 0)'],
  ['== 0;','== 1;'],
 ]){
  assert.ok(sample.includes(before), 'mutation must change source');
  assert.throws(()=>assertSamplingContract(sample.replace(before,after)), {name:'AssertionError'});
 }
});
test('finite owner capacity and disabled path are checked before occupation',()=>{
 const cap=body('perf_can_record','perf_next_dropped');
 assert.match(cap,/!enabled/);
 assert.match(cap,/capacity < 1 \|\| capacity > 65536/);
 assert.match(cap,/occupied >= 0 && occupied < capacity/);
});
test('saturating drop count and monotonic-only elapsed math',()=>{
 const elapsed=body('perf_duration_ns','perf_can_record');
 assert.match(elapsed,/started_ns <= 0 \|\| finished_ns < started_ns/);
 assert.match(elapsed,/finished_ns - started_ns/);
 const drop=executable.split('pub fnc perf_next_dropped')[1];
 assert.match(drop,/dropped >= 2147483647/);
 assert.match(drop,/return dropped \+ 1/);
});
