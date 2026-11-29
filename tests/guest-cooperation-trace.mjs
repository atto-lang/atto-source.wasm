import {Admission,GuestCooperationBudget} from '../src/guest-cooperation-budget.mjs';
const b=new GuestCooperationBudget(10_000_000);
let seed=0x12345678;
for(let i=0;i<20000;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const w=(seed&127)+1;
  let a=b.admitOperation(w);
  console.log(a+','+b.remainingFuel);
  if(a===Admission.DispatchFull){
    b.beginDispatch();a=b.admitOperation(w);console.log(a+','+b.remainingFuel);
  }
}
