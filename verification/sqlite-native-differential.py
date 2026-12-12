"""Actual canonical native C SQLite provider trace runner.
No ACKs: pending and retained budgets coincide in this scoped comparison.
"""
import ctypes as C
import itertools
import json
import os
import sys
import tempfile
class Owner(C.Structure):
    _fields_=[(n,C.c_uint64) for n in ('tenant','actor','incarnation','issuer')]
class Result(C.Structure):
    _fields_=[('status',C.c_int),('version',C.c_int64),('sequence',C.c_int64)]
lib=C.CDLL(sys.argv[1])
def bind(name,args):
    f=getattr(lib,name);f.argtypes=args;f.restype=C.c_int;return f
P=C.c_void_p; U8=C.c_uint8*32
opn=bind('atto_gate_open',[Owner,C.c_uint64,C.c_char_p,C.POINTER(P)])
put=bind('atto_gate_put',[P,Owner,C.c_char_p,C.POINTER(C.c_uint8),C.c_char_p,C.c_int64,P,C.c_size_t,C.c_int64,C.c_int64,C.POINTER(Result)])
retire=bind('atto_gate_retire',[P,Owner])
destroy=bind('atto_gate_destroy',[C.POINTER(P),Owner])
actions=[(b'a',b'k',0,b'\x01',0),(b'a',b'k',0,b'\x02',0),
         (b'b',b'k',1,b'\x01\x02',0),(b'c',b'z',0,b'',0),
         (b'a',b'k',0,b'\x01',1),(b'd',b'k',2,b'\x03',0)]
out=[]
with tempfile.TemporaryDirectory() as tmp:
    for n,budget in ((2,4),(4,2)):
        for i,trace in enumerate(itertools.product(range(len(actions)),repeat=4)):
            path=os.path.join(tmp,'db')
            owner=Owner(1,2,1,3); gate=P()
            assert opn(owner,4,os.fsencode(path),C.byref(gate))==0
            try:
                rows=[]
                for index in trace:
                    op,key,v,payload,d=actions[index]
                    digest=U8();digest[0]=d; buf=C.create_string_buffer(payload);res=Result()
                    rc=put(gate,owner,op,digest,key,v,buf,len(payload),n,budget,C.byref(res))
                    assert rc==0,(rc,res.status)
                    rows.append([res.status,str(res.version),str(res.sequence)])
                out.append(rows)
            finally:
                assert retire(gate,owner)==0
                assert destroy(C.byref(gate),owner)==0 and not gate.value
                for suffix in ('','-wal','-shm'):
                    if os.path.exists(path+suffix):os.unlink(path+suffix)
print(json.dumps(out,separators=(',',':')))
