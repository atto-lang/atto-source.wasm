import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyReplayGuestTranscript} from '../scripts/replay-guest-receipts.mjs';
const expected=readFileSync(new URL('../contracts/replay_stream_v1/expected-receipts.txt',import.meta.url));
const lines=expected.toString('ascii').trimEnd().split('\n');
const result=(stdout=expected,overrides={})=>({status:0,signal:null,error:undefined,stdout,stderr:Buffer.alloc(0),...overrides});
const encode=xs=>Buffer.from(xs.join('\n')+'\n');
test('exact ordered transcript accepted, without claiming execution',()=>{
  assert.deepEqual(verifyReplayGuestTranscript(result()),{receipts:80,terminal:1,scope:'TRANSCRIPT_ONLY'});
});
test('all receipt omissions, replacements, duplications and adjacent swaps refused',()=>{
  let mutations=0;
  for(let i=0;i<80;i++){
    for(const xs of [
      lines.filter((_,j)=>j!==i),
      lines.map((x,j)=>j===i?'REPLAY-PASS|unexpected':x),
      [...lines.slice(0,i),lines[i],...lines.slice(i)],
      lines.map((x,j)=>j===i?lines[i+1]:j===i+1?lines[i]:x)
    ]) {
      assert.throws(()=>verifyReplayGuestTranscript(result(encode(xs))));
      mutations++;
    }
  }
  assert.equal(mutations,320);
  console.log('REPLAY_TRANSCRIPT_MUTATIONS_REJECTED='+mutations);
});
test('terminal marker, extra output, malformed bytes and process failures refused',()=>{
  for(const stdout of [
    encode(lines.slice(0,-1)),encode([...lines,lines.at(-1)]),
    Buffer.concat([expected,Buffer.from('extra\n')]),
    expected.subarray(0,-1),Buffer.from(expected.toString().replaceAll('\n','\r\n')),
    Buffer.concat([Buffer.from([0xff]),expected])
  ]) assert.throws(()=>verifyReplayGuestTranscript(result(stdout)));
  for(const overrides of [
    {status:1},{status:null},{signal:'SIGTERM'},{error:new Error('timeout')},
    {stderr:Buffer.from('unexpected diagnostic')},{stdout:expected.toString()}
  ]) assert.throws(()=>verifyReplayGuestTranscript(result(expected,overrides)));
});
