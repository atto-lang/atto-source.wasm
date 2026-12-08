import {prefix_mask,valid_mask,next_init,next_drop,complete} from '../src/cleanup-capture-map.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

function exercise() {
  let comparisons=0;
  function oracle(mask) {
    if(typeof mask!=='bigint'||mask<0n||mask>0xffffffffffffffffn)return -1;
    let n=0, gap=false;
    for(let bit=0;bit<64;bit++){
      if((mask & (1n<<BigInt(bit)))===0n)gap=true;
      else {if(gap)return -1;n++;}
    }
    return n;
  }
  function compare(capacity,mask,ordinal=oracle(mask)){
    const accepted=Number.isInteger(capacity)&&capacity>=0&&capacity<=64&&ordinal>=0&&ordinal<=capacity;
    const wantInit=accepted&&ordinal<capacity?ordinal:-1;
    const wantDrop=accepted?ordinal-1:-1;
    if(valid_mask(capacity,mask)!==accepted||next_init(capacity,mask)!==wantInit||
       next_drop(capacity,mask)!==wantDrop||complete(capacity,mask)!==(accepted&&ordinal===capacity)){
      throw Error(`cleanup parity mismatch capacity=${capacity} mask=${mask}`);
    }
    comparisons++;
  }
  for(let raw=0;raw<65536;raw++){
    const mask=BigInt(raw),ordinal=oracle(mask);
    for(let capacity=0;capacity<=16;capacity++)compare(capacity,mask,ordinal);
  }
  for(let capacity=0;capacity<=64;capacity++){
    for(let count=0;count<=capacity;count++){
      // Build legal prefixes with a per-bit loop independently of prefix_mask.
      let mask=0n;for(let bit=0;bit<count;bit++)mask|=1n<<BigInt(bit);
      if(prefix_mask(count)!==mask)throw Error('prefix constructor mismatch');
      compare(capacity,mask);
      for(let bit=0;bit<64;bit++)compare(capacity,mask^(1n<<BigInt(bit)));
    }
  }
  for(const capacity of [-1,65,1.5,NaN,Infinity,'2'])compare(capacity,0n);
  for(const mask of [-1n,1n<<64n,0,1,'1',null,undefined])compare(64,mask);
  for(const invalid of [-1,65,1.5,NaN]){
    let denied=false;try{prefix_mask(invalid)}catch(e){denied=e instanceof RangeError;}
    if(!denied)throw Error('invalid prefix count admitted');
  }
  return {comparisons,invalid_count_controls:4,claim:'HOST_HELPER_ONLY'};
}

test('cleanup ordinal map refines independent per-bit oracle',()=>{
  const receipt=exercise();
  assert.equal(receipt.comparisons,1253550);
  assert.equal(receipt.invalid_count_controls,4);
  console.log(JSON.stringify(receipt));
});
