import ctypes as c, itertools, subprocess as s, json, random, pathlib, tempfile
p=pathlib.Path(__file__).parents[1]/'runtime/actor_terminal_drain.c'
assert s.check_output(['git','hash-object',str(p)],text=True).strip()=='133b922456f5fbfdb95a70ba00b71d22303823c3'
lo=[*range(9),127,255,2**31-1,2**31,2**32-1]; rng=random.Random(0xA770); cases=list(itertools.product(lo,repeat=2))+[(rng.getrandbits(32),rng.getrandbits(32)) for _ in range(4096)]
edges={(0,0):1,(1,1):2,(1,2):5,(2,3):3,(3,4):4,(3,5):5}; expected=[[edges.get((p,e),-1),int(p==4)] for p,e in cases]
node='const fs=require("node:fs"); (async()=>{const {instance}=await WebAssembly.instantiate(fs.readFileSync(process.argv[1]));const {actor_terminal_drain_step:s,actor_terminal_drain_refundable:r}=instance.exports; console.log(JSON.stringify(JSON.parse(fs.readFileSync(0,"utf8")).map(([p,e])=>[s(p,e),r(p)])));})().catch(e=>{console.error(e);process.exitCode=1});'
with tempfile.TemporaryDirectory() as tmp:
 for opt in ['-O0','-O2','-O3']:
  native=f'{tmp}/{opt}.so'; wasm=f'{tmp}/{opt}.wasm'; base=['clang','-std=c17','-Wall','-Wextra','-Werror',opt]; s.run(base+['-shared','-fPIC',str(p),'-o',native],check=True);s.run(base+['--target=wasm32-unknown-unknown','-nostdlib','-Wl,--no-entry','-Wl,--export=actor_terminal_drain_step','-Wl,--export=actor_terminal_drain_refundable',str(p),'-o',wasm],check=True)
  lib=c.CDLL(native); step=lib.actor_terminal_drain_step; refund=lib.actor_terminal_drain_refundable; step.argtypes=[c.c_uint32,c.c_uint32];refund.argtypes=[c.c_uint32];step.restype=refund.restype=c.c_int32
  got=[[step(p,e),refund(p)] for p,e in cases]; w=s.run(['node','-e',node,wasm],input=json.dumps(cases),text=True,capture_output=True,check=True); assert not w.stderr; assert got==json.loads(w.stdout)==expected; print(opt,len(cases),4*len(cases),'PASS')
print('total',len(cases)*4*3)
