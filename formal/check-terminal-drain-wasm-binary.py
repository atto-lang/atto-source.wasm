"""Symbolic validation of the two compiled drain exports; restricted Wasm subset."""
import sys
from pathlib import Path

class Reader:
    def __init__(self, data): self.data, self.i = data, 0
    def byte(self):
        if self.i >= len(self.data): raise ValueError('truncated binary')
        v = self.data[self.i]; self.i += 1; return v
    def leb(self, signed=False):
        v = 0
        for j in range(5):
            b = self.byte(); v |= (b & 127) << (7*j)
            if b < 128:
                if signed and b & 64: v -= 1 << (7*(j+1))
                if not (-2**31 <= v < 2**31 if signed else 0 <= v < 2**32): raise ValueError('LEB range')
                return v
        raise ValueError('LEB too long')
    def take(self,n):
        if self.i+n > len(self.data): raise ValueError('truncated section')
        v=self.data[self.i:self.i+n]; self.i+=n; return v
    def end(self): return self.i == len(self.data)
    def name(self): return self.take(self.leb()).decode('utf8')

def require(x):
    if not x: raise ValueError('unsupported binary shape')

def parse_seq(r):
    seq=[]
    while True:
        op=r.byte()
        if op==0x0b: return seq
        if op==2:
            require(r.byte()==0x40); seq.append((op,parse_seq(r)))
        elif op in (0x0c,0x0d,0x20,0x21): seq.append((op,r.leb()))
        elif op==0x0e:
            n=r.leb(); require(n<64); seq.append((op,[r.leb() for _ in range(n+1)]))
        elif op==0x41: seq.append((op,r.leb(True)))
        elif op in (0x0f,0x1b,0x45,0x46): seq.append((op,None))
        else: raise ValueError(f'unsupported opcode {op:#x}')

def load(data):
    r=Reader(data); require(r.take(8)==b'\0asm\x01\0\0\0'); sections={}
    while not r.end():
        k=r.byte(); body=r.take(r.leb())
        if k==0: continue
        require(k not in sections and k in (1,3,5,6,7,10)); sections[k]=body
    types=Reader(sections[1]); signatures=[]
    for _ in range(types.leb()):
        require(types.byte()==0x60); params=types.take(types.leb()); results=types.take(types.leb())
        require(all(x==0x7f for x in params) and results==b'\x7f'); signatures.append(len(params))
    require(types.end())
    f=Reader(sections[3]); ids=[f.leb() for _ in range(f.leb())]; require(f.end() and len(ids)==2)
    ex=Reader(sections[7]); exports={}
    for _ in range(ex.leb()):
        name=ex.name(); kind=ex.byte(); idx=ex.leb(); require(name not in exports)
        if kind==0: exports[name]=idx
        else: require(kind==2 and name=='memory')
    require(ex.end() and set(exports)=={'actor_terminal_drain_step','actor_terminal_drain_refundable'})
    c=Reader(sections[10]); require(c.leb()==len(ids)); funcs=[]
    for typ in ids:
        b=Reader(c.take(c.leb())); require(b.leb()==0); seq=parse_seq(b); require(b.end()); funcs.append((signatures[typ],seq))
    require(c.end() and set(exports.values())=={0,1})
    return {name:funcs[idx] for name,idx in exports.items()}

def bv(x): return f'(_ bv{x%2**32} 32)'
def pred(x): return f'(distinct {x} {bv(0)})'
def both(a,b): return f'(and {a} {b})'
def neg(x): return f'(not {x})'

def paths(seq, args):
    # Outcomes: normal, return, or branch depth. Stack and locals are immutable per path.
    def run(seq, stack, loc, cond):
        if not seq:
            yield ('normal',0,stack,loc,cond); return
        (op,v), *tail=seq
        def onward(st,ls=loc,c=cond): return run(tail,st,ls,c)
        if op==2:
            for kind,d,st,ls,c in run(v,stack,loc,cond):
                if kind=='normal':
                    require(len(st)==len(stack)); yield from onward(st,ls,c)
                elif kind=='branch' and d==0: yield from onward(stack,ls,c)
                else: yield (kind,d-1 if kind=='branch' else d,st,ls,c)
        elif op==0x20: yield from onward(stack+(loc[v],))
        elif op==0x21:
            require(stack and v<len(loc)); ls=list(loc); ls[v]=stack[-1]; yield from onward(stack[:-1],tuple(ls))
        elif op==0x41: yield from onward(stack+(bv(v),))
        elif op==0x46:
            require(len(stack)>=2); a,b=stack[-2:]; yield from onward(stack[:-2]+(f'(ite (= {a} {b}) {bv(1)} {bv(0)})',))
        elif op==0x45:
            require(stack); yield from onward(stack[:-1]+(f'(ite (= {stack[-1]} {bv(0)}) {bv(1)} {bv(0)})',))
        elif op==0x1b:
            require(len(stack)>=3); a,b,c=stack[-3:]; yield from onward(stack[:-3]+(f'(ite {pred(c)} {a} {b})',))
        elif op==0x0f:
            require(stack); yield ('return',0,stack,loc,cond)
        elif op==0x0c: yield ('branch',v,stack,loc,cond)
        elif op==0x0d:
            require(stack); c=pred(stack[-1]); yield ('branch',v,stack[:-1],loc,both(cond,c)); yield from onward(stack[:-1],loc,both(cond,neg(c)))
        elif op==0x0e:
            require(stack); tests=[f'(= {stack[-1]} {bv(i)})' for i in range(len(v)-1)]
            for d,c in zip(v[:-1],tests): yield ('branch',d,stack[:-1],loc,both(cond,c))
            yield ('branch',v[-1],stack[:-1],loc,both(cond,neg('(or '+' '.join(tests)+')') if tests else 'true'))
        else: raise ValueError('unhandled instruction')
    result=[]
    for kind,d,stack,loc,cond in run(seq,(),tuple(args),'true'):
        require(kind in ('normal','return') and stack and (kind=='return' or len(stack)==1)); result.append((cond,stack[-1]))
    require(result); return result

def queries(data):
    funcs=load(data); out=['(set-logic QF_BV)','(declare-const p (_ BitVec 32))','(declare-const e (_ BitVec 32))']
    expected=bv(-1)
    for p,e,n in [(0,0,1),(1,1,2),(1,2,5),(2,3,3),(3,4,4),(3,5,5)]:
        expected=f'(ite (and (= p {bv(p)}) (= e {bv(e)})) {bv(n)} {expected})'
    for name,args,oracle in [('actor_terminal_drain_step',['p','e'],expected),('actor_terminal_drain_refundable',['p'],f'(ite (= p {bv(4)}) {bv(1)} {bv(0)})')]:
        count,seq=funcs[name]; require(count==len(args)); ps=paths(seq,args)
        coverage='(or '+' '.join(c for c,_ in ps)+')' if len(ps)>1 else ps[0][0]
        bad=[f'(and {c} (distinct {v} {oracle}))' for c,v in ps]
        out+=['(push)',f'(assert (or (not {coverage}) {" ".join(bad)}))','(check-sat)','(pop)']
    return '\n'.join(out)+'\n'

if __name__=='__main__': print(queries(Path(sys.argv[1]).read_bytes()),end='')
