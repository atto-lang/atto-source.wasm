import {spawnSync} from 'node:child_process';

// Host-only execution boundary. This is not an OS memory sandbox.
export function runBoundedOwnershipChild(script,args,{timeout=120000,maxBuffer=512*1024}={}){
  if(!Number.isSafeInteger(timeout)||timeout<1||timeout>120000||!Number.isSafeInteger(maxBuffer)||maxBuffer<1||maxBuffer>512*1024)throw new TypeError('invalid child limits');
  const child=spawnSync(process.execPath,['--max-old-space-size=192',script,...args],{
    timeout,maxBuffer,encoding:'utf8',killSignal:'SIGKILL',windowsHide:true,
    env:{PATH:process.env.PATH??'',NODE_OPTIONS:''},stdio:['ignore','pipe','pipe']
  });
  if(child.error||child.signal!==null||child.status!==0){
    return {ok:false,reason:child.error?.code??child.signal??'NONZERO_EXIT',stderr:String(child.stderr??'').slice(0,4096)};
  }
  return {ok:true,stdout:child.stdout,stderr:child.stderr};
}
