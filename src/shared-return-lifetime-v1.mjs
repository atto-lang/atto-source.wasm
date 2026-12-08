import {solveLifetimeRegionsV1} from './lifetime-regions-v1.mjs';
// Trusted compiler-owned facts only; not an untrusted object/index boundary.
export function instantiateSharedReturnV1(points, binders, inputBinders, resultBinder, origins, edges, required, allowed, uses) {
  const invalid=()=>{throw new RangeError('E_LIFETIME_REGION_INPUT');};
  const index=(n,limit)=>Number.isInteger(n)&&n>=0&&n<limit;
  if(!Number.isInteger(points)||points<1||points>64||!Number.isInteger(binders)||binders<1||binders>64||
    ![inputBinders,origins,edges,required,allowed].every(Array.isArray)||inputBinders.length<1||inputBinders.length>64||
    required.length!==inputBinders.length||allowed.length!==inputBinders.length||origins.length<1||
    origins.length>inputBinders.length||edges.length>4096||!index(resultBinder,binders))invalid();
  const mask=(1n<<BigInt(points))-1n;
  const validMask=x=>typeof x==='bigint'&&x>=0n&&x<=mask;
  if(!validMask(uses))invalid();
  for(let i=0;i<inputBinders.length;i++)if(!index(inputBinders[i],binders)||!validMask(required[i])||!validMask(allowed[i]))invalid();
  for(const e of edges)if(!Array.isArray(e)||e.length!==2||!index(e[0],binders)||!index(e[1],binders))invalid();
  let slots=0n;
  for(const i of origins){if(!index(i,inputBinders.length))invalid();const bit=1n<<BigInt(i);if(slots&bit)invalid();slots|=bit;}
  let reach=1n<<BigInt(resultBinder);
  for(let pass=0;pass<binders;pass++){
    const old=reach;
    for(const [a,b] of edges)if(reach&(1n<<BigInt(b)))reach|=1n<<BigInt(a);
    if(reach===old)break;
  }
  const deny=status=>Object.freeze({status,regions:Object.freeze([]),originSlots:0n});
  for(const i of origins)if(!(reach&(1n<<BigInt(inputBinders[i]))))return deny('UNPROVEN_ORIGIN');
  const vars=Array.from({length:binders},()=>({required:0n,allowed:mask}));
  for(let i=0;i<inputBinders.length;i++){
    const v=vars[inputBinders[i]];v.required|=required[i];v.allowed&=allowed[i];
  }
  vars[resultBinder].required|=uses;
  const regions=solveLifetimeRegionsV1(points,vars,edges);
  return regions===null?deny('INFEASIBLE'):Object.freeze({status:'ACCEPTED',regions,originSlots:slots});
}
