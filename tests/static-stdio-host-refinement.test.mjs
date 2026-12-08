import test from 'node:test';
import assert from 'node:assert/strict';
import {BufferedStdioHost} from '../src/buffered-stdio-host.mjs';
const gate=()=>{let open;const promise=new Promise(r=>{open=r});return {promise,open}};
test('actual bounded host admission: exhaustive gated cancellation and terminal schedules',{timeout:30000},async()=>{
  let histories=0, comparisons=0;
  for(const cap of [1,2,3])for(const byteCap of [2,3,4])for(let mask=0;mask<16;mask++)for(const terminal of ['seal','abort']){
    const entered=gate(),release=gate(),writes=[];
    const q=new BufferedStdioHost(async s=>{writes.push(s);entered.open();await release.promise},cap,byteCap,4,8);
    const rows=[];
    function invariant(){
      const live=rows.filter(x=>x.state==='accepted'),wait=rows.filter(x=>x.state==='waiting');
      assert.deepEqual(q.accounting,{acceptedRecords:live.length,acceptedBytes:live.reduce((a,x)=>a+x.n,0),pendingRecords:wait.length,pendingBytes:wait.reduce((a,x)=>a+x.n,0)});
      comparisons++;
    }
    function fits(n){const accepted=rows.filter(x=>x.state==='accepted');return accepted.length<cap&&accepted.reduce((a,x)=>a+x.n,0)+n<=byteCap}
    function promote(){for(const row of rows){if(row.state!=='waiting')continue;if(!fits(row.n))break;row.state='accepted'}}
    const first=q.admit('é');rows.push({h:first,state:'accepted',n:2,text:'é'});assert.equal((await first.admitted).ok,true);await entered.promise;invariant();
    for(let i=0;i<4;i++){
      const text=i%2===0?'x':'é',n=i%2===0?1:2;
      const h=q.admit(text),state=!rows.some(x=>x.state==='waiting')&&fits(n)?'accepted':'waiting';
      const row={h,state,n,text};rows.push(row);invariant();
      if(mask&(1<<i)){
        const cancelled=state==='waiting';assert.equal(h.cancel(),cancelled);
        if(cancelled){row.state='cancelled';assert.equal((await h.admitted).code,'CANCELLED');promote();}
        invariant();
      }
    }
    const expected=rows.filter(x=>x.state==='accepted').map(x=>x.text);
    if(terminal==='abort'){
      assert.equal(q.abort(),true);
      for(const row of rows){if(row!==rows[0]&&row.state==='accepted'||row.state==='waiting')row.state='failed'}
      invariant();assert.equal((await q.seal()).code,'ABORTED');
      release.open();await q.quiescence;assert.deepEqual(writes,['é']);
    }else{
      const closed=q.seal();
      for(const row of rows)if(row.state==='waiting')row.state='failed';
      invariant();release.open();assert.equal((await closed).ok,true);await q.quiescence;assert.deepEqual(writes,expected);
    }
    assert.deepEqual(q.accounting,{acceptedRecords:0,acceptedBytes:0,pendingRecords:0,pendingBytes:0});comparisons++;
    histories++;
  }
  assert.equal(histories,288);
  console.log('HOST_REFINEMENT_RECEIPT',JSON.stringify({histories,comparisons}));
});
