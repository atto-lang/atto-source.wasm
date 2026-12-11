import {spawn} from 'node:child_process';

// POSIX process-group supervision, not a memory or hostile-process sandbox.
// The trusted runner core's nested guest children inherit this group.
export function runBoundedOwnershipChild(script,args,{timeout=120000,maxBuffer=512*1024}={}){
  if(!Number.isSafeInteger(timeout)||timeout<1||timeout>120000||!Number.isSafeInteger(maxBuffer)||maxBuffer<1||maxBuffer>512*1024)throw new TypeError('invalid child limits');
  if(!['linux','darwin','freebsd'].includes(process.platform))return Promise.resolve({ok:false,reason:'UNSUPPORTED_PROCESS_GROUP',stderr:''});
  return new Promise(resolve=>{
    const child=spawn(process.execPath,['--max-old-space-size=192',script,...args],{
      detached:true,windowsHide:true,env:{PATH:process.env.PATH??'',NODE_OPTIONS:''},stdio:['ignore','pipe','pipe']
    });
    const stdout=[],stderr=[];let bytes=0,reason=null,finished=false,deadline,grace;
    const diagnostic=()=>Buffer.concat(stderr).toString('utf8').slice(0,4096);
    function finish(result){if(finished)return;finished=true;clearTimeout(deadline);clearTimeout(grace);resolve(result);}
    function abort(why){
      if(reason||finished)return;reason=why;
      try{if(child.pid)process.kill(-child.pid,'SIGKILL');}catch(error){
        if(error.code!=='ESRCH')reason='PROCESS_GROUP_KILL_FAILED';
        if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
      }
      // A descendant that escaped the group must not leave this gate hung.
      grace=setTimeout(()=>{
        child.stdout.destroy();child.stderr.destroy();child.unref();
        finish({ok:false,reason:reason==='PROCESS_GROUP_KILL_FAILED'?reason:'PROCESS_GROUP_DRAIN_TIMEOUT',stderr:diagnostic()});
      },2000);
    }
    function collect(target,chunk){
      if(reason||finished)return;
      if(chunk.length>maxBuffer-bytes){abort('ENOBUFS');return;}
      bytes+=chunk.length;target.push(chunk);
    }
    child.stdout.on('data',chunk=>collect(stdout,chunk));
    child.stderr.on('data',chunk=>collect(stderr,chunk));
    child.on('error',error=>abort(error.code??'SPAWN_ERROR'));
    child.on('close',(code,signal)=>{
      if(reason||signal!==null||code!==0){finish({ok:false,reason:reason??signal??'NONZERO_EXIT',stderr:diagnostic()});return;}
      finish({ok:true,stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8')});
    });
    deadline=setTimeout(()=>abort('ETIMEDOUT'),timeout);
  });
}
