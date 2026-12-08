import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexLoanLayoutV1 } from '../src/index-loan-ranges-v1.mjs';

test('field lane separation matches concrete byte sets', () => {
  let cases = 0, separated = 0;
  for (let n=1;n<=4;n++) for(let s=1;s<=5;s++)
  for(let o=0;o<s;o++) for(let w=1;w<=s-o;w++) {
    const a=indexLoanLayoutV1(3n,...[n,s,o,w].map(BigInt));
    for(let p=0;p<s;p++) for(let q=1;q<=s-p;q++)
    for(let lo=0;lo<n;lo++) for(let hi=lo+1;hi<=n;hi++)
    for(let l=0;l<n;l++) for(let h=l+1;h<=n;h++) {
      const bytes=new Set();
      for(let i=lo;i<hi;i++) for(let x=0;x<w;x++) bytes.add(3+i*s+o+x);
      let overlap=false;
      for(let j=l;j<h;j++) for(let x=0;x<q;x++) overlap ||= bytes.has(3+j*s+p+x);
      const actual=a.fieldRangesDisjoint(...[lo,hi,p,q,l,h].map(BigInt));
      assert.equal(actual,!overlap); cases++; separated+=Number(actual);
    }
  }
  assert.deepEqual([cases,separated],[54166,27230]);
  console.log(JSON.stringify({cases,separated}));
});

test('invalid fields and indices fail before separation', () => {
  const a=indexLoanLayoutV1(0n,2n,4n,0n,2n), max=(1n<<64n)-1n;
  for(const pair of [[0n,0n],[4n,1n],[max,2n],[-1n,1n],[0,1n]])
    assert.throws(()=>a.fieldRangesDisjoint(0n,1n,...pair,1n,2n),{message:'E_INDEX_LAYOUT'});
  for(const r of [[1n,1n],[0n,3n],[-1n,1n],[0,1n]]) {
    assert.throws(()=>a.fieldRangesDisjoint(0n,1n,2n,2n,...r),{message:'E_INDEX_RANGE'});
    assert.throws(()=>a.fieldRangesDisjoint(...r,2n,2n,1n,2n),{message:'E_INDEX_RANGE'});
  }
  assert.throws(()=>indexLoanLayoutV1(0n,0n,1n,0n,1n),{message:'E_INDEX_LAYOUT'});
  assert.throws(()=>indexLoanLayoutV1(0n,max,2n,0n,1n),{message:'E_INDEX_LAYOUT'});
  const end=indexLoanLayoutV1((1n<<32n)-4n,1n,4n,0n,2n);
  assert.deepEqual(end.fieldBytes(0n),[(1n<<32n)-4n,(1n<<32n)-2n]);
  assert.equal(end.fieldRangesDisjoint(0n,1n,2n,2n,0n,1n),true);
  assert.equal(a.rangesDisjoint(0n,1n,1n,2n),true);
  assert.equal(a.rangesDisjoint(0n,2n,1n,2n),false);
});

test('admitted field footprints address real shared WebAssembly linear memory', () => {
  const memory = new WebAssembly.Memory({initial:1,maximum:1,shared:true});
  assert.ok(memory.buffer instanceof SharedArrayBuffer);
  const count=128n,stride=8n;
  const a=indexLoanLayoutV1(16n,count,stride,0n,4n);
  const b=indexLoanLayoutV1(16n,count,stride,4n,4n);
  assert.equal(a.fieldRangesDisjoint(0n,count,4n,4n,0n,count),true);
  const bytes=new Uint8Array(memory.buffer); bytes.fill(0x11);
  for(let i=0n;i<count;i++) {
    const [al,ah]=a.fieldBytes(i),[bl,bh]=b.fieldBytes(i);
    bytes.fill(0xA5,Number(al),Number(ah));
    bytes.fill(0x5A,Number(bl),Number(bh));
  }
  for(let i=0;i<Number(count);i++) {
    assert.deepEqual([...bytes.slice(16+i*8,24+i*8)],[165,165,165,165,90,90,90,90]);
  }
  assert.ok(bytes.slice(0,16).every(x=>x===0x11));
  assert.ok(bytes.slice(16+Number(count*stride)).every(x=>x===0x11));
});
