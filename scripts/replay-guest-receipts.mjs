// Transcript validation only: callers must independently establish real guest execution.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const manifest = readFileSync(new URL('../contracts/replay_stream_v1/expected-receipts.txt', import.meta.url));
const fixture = readFileSync(new URL('../contracts/replay_stream_v1/native-replay-stream-contract.atto', import.meta.url));
const blob = bytes => createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const lines = manifest.toString('ascii').split('\n');
assert.equal(lines.length, 82, 'expected 80 receipts plus terminal and newline');
assert.equal(lines.at(-1), '');
assert.equal(lines.at(-2), 'REPLAY-CONTRACT-DONE');
assert.ok(lines.slice(0,80).every(line => /^REPLAY-PASS\|[a-z0-9-]+$/.test(line)));
assert.equal(new Set(lines.slice(0,80)).size, 80);
assert.equal(blob(fixture), 'c38dde38a38d061f31b1455568e9162d5703022b');
const sourceLabels = [...fixture.toString('utf8').matchAll(/,\s*"([a-z0-9-]+)"\);/g)].map(x => 'REPLAY-PASS|'+x[1]);
assert.deepEqual(sourceLabels, lines.slice(0,80));

// Accept only an explicitly captured child-process result. No output parsing
// can establish which compiler or artifact ran; that provenance is a separate gate.
export function verifyReplayGuestTranscript({status, signal, error, stdout, stderr}) {
  assert.equal(error, undefined, 'guest launch/timeout error');
  assert.equal(signal, null, 'guest terminated by signal');
  assert.equal(status, 0, 'guest exit must be zero');
  assert.ok(Buffer.isBuffer(stdout) && Buffer.isBuffer(stderr), 'raw captured bytes required');
  assert.equal(stderr.length, 0, 'unexpected guest stderr');
  assert.equal(stdout.length, manifest.length, 'unexpected receipt transcript length');
  assert.ok(stdout.equals(manifest), 'wrong receipt content or order');
  return Object.freeze({receipts:80, terminal:1, scope:'TRANSCRIPT_ONLY'});
}
