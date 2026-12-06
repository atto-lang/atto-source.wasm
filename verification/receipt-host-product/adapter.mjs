import {createInterface} from 'node:readline';
import {createMultiPoolReservationLedger as make} from '../../src/multi-pool-reservation-ledger-v1.mjs';
import {once} from 'node:events';
const charges=[[1n,0n],[0n,2n],[3n,0n],[0n,4n],[2n,1n],[1n,2n],[4n,1n],[1n,4n]];
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 const v=line.split(' ').map(Number);if(v.length%3)throw Error('operation shape');
 const ledgers=[make([8n,8n],2),make([8n,8n],2)],handles=Array(8).fill(null),rows=[];
 for(let i=0;i<v.length;i+=3){
  const [kind,l,h]=v.slice(i,i+3);if(![0,1].includes(kind)||![0,1].includes(l)||!Number.isInteger(h)||h<0||h>7)throw Error('operation range');
  let ok;if(kind===0){handles[h]=ledgers[l].reserve(charges[h]);ok=handles[h]!==null;}else ok=ledgers[l].acknowledgeReclaim(handles[h]);
  rows.push([Number(ok),...ledgers[0].snapshot(),...ledgers[1].snapshot()].join(' '));
 }
 if(!process.stdout.write(rows.join('\n')+'\n'))await once(process.stdout,'drain');
}
