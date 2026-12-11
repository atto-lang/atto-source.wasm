// Trusted host supplies the expected digest independently of cached bytes.
import {snapshotGuestBytes} from './snapshot-guest-bytes.mjs';
import {admit_browser_guest,MAX_WASM_BYTES} from './browser-tenant-guest-admission.mjs';
export async function admitPinnedBrowserGuest(input,expectedSha256){
  if(typeof expectedSha256!=='string'||!/^[0-9a-f]{64}$/.test(expectedSha256))
    throw new TypeError('E_PIN_FORMAT');
  // Snapshot before the first await. The caller never owns this backing store.
  const bytes=snapshotGuestBytes(input,MAX_WASM_BYTES);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const actual=Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
  if(actual!==expectedSha256)throw Error('E_PIN: artifact digest mismatch');
  return admit_browser_guest(bytes);
}
