"""Translation validation of a trusted compiler's restricted x86-64 reducer object."""
import re
import subprocess
import sys


def need(x):
    if not x:
        raise ValueError('unsupported object or instruction shape')


def bv(n):
    return f'(_ bv{n % 2**32} 32)'


def disassemble(path):
    # The object is a locally generated ELF, not arbitrary untrusted input.
    rel = subprocess.check_output(['readelf', '-rW', path], text=True)
    need(all(name == '.rela.eh_frame' for name in re.findall(r"Relocation section '([^']+)'", rel)))
    raw = subprocess.check_output(['objdump', '-d', '-Mintel', '--no-show-raw-insn', path], text=True)
    need('file format elf64-x86-64' in raw)
    funcs = {}
    name = None
    for line in raw.splitlines():
        if m := re.fullmatch(r'([0-9a-f]+) <([^>]+)>:', line):
            name = m[2]
            need(name not in funcs)
            funcs[name] = {}
        elif m := re.fullmatch(r'\s*([0-9a-f]+):\s*([a-z][a-z0-9]*)\s*(.*?)\s*', line):
            need(name is not None)
            addr = int(m[1], 16)
            need(addr not in funcs[name])
            funcs[name][addr] = (m[2], m[3])
        elif re.match(r"\s*[0-9a-f]+:", line):
            raise ValueError("unparsed instruction line")
    need(set(funcs) == {'actor_terminal_drain_step', 'actor_terminal_drain_refundable'})
    return funcs


def execute(code, args):
    addresses = sorted(code)
    nxt = dict(zip(addresses, addresses[1:]))
    result = []
    registers = {'eax', 'ecx', 'edi', 'esi', 'edx'}
    def visit(pc, env, flags, cond, seen):
        need(pc in code and pc not in seen)
        op, operands = code[pc]
        env = env.copy()
        seen = seen | {pc}
        parts = operands.split(',')
        def value(s):
            if s in registers: return env[s]
            need(re.fullmatch(r'-?(?:0x[0-9a-f]+|[0-9]+)', s))
            return bv(int(s, 0))
        def put(r,v):
            need(r in registers)
            env[r] = v
        def pred(s):
            need(flags is not None)
            a,b = flags
            eq = f'(= {a} {b})'
            if s == 'e': return eq
            if s == 'ne': return f'(not {eq})'
            if s == 'g': return f'(bvsgt {a} {b})'
            raise ValueError('unsupported condition '+s)
        if op == 'ret':
            need(not operands)
            result.append((cond,env['eax'])); return
        if op in ('je','jne','jg','jmp'):
            m = re.fullmatch(r'([0-9a-f]+) <[^>]+>', operands)
            need(m is not None)
            target = int(m[1],16)
            if op == 'jmp': visit(target,env,flags,cond,seen); return
            c = pred(op[1:])
            visit(target,env,flags,f'(and {cond} {c})',seen)
            visit(nxt[pc],env,flags,f'(and {cond} (not {c}))',seen); return
        if op == 'cmp':
            need(len(parts)==2); flags = tuple(map(value,parts))
        elif op == 'test':
            need(len(parts)==2 and parts[0]==parts[1]); flags = (value(parts[0]),bv(0))
        elif op == 'mov':
            need(len(parts)==2); put(parts[0],value(parts[1]))
        elif op == 'xor':
            need(len(parts)==2 and parts[0]==parts[1]); put(parts[0],bv(0)); flags=None
        elif op == 'neg':
            need(len(parts)==1); put(parts[0],f'(bvneg {value(parts[0])})'); flags=None
        elif op == 'or':
            need(len(parts)==2); put(parts[0],f'(bvor {value(parts[0])} {value(parts[1])})'); flags=None
        elif op in ('sete','setne'):
            need(operands in ('al','cl','dl'))
            r={'al':'eax','cl':'ecx','dl':'edx'}[operands]
            put(r,f'(bvor (bvand {value(r)} {bv(0xffffff00)}) (ite {pred(op[3:])} {bv(1)} {bv(0)}))')
        elif op in ('cmove','cmovne'):
            need(len(parts)==2); put(parts[0],f'(ite {pred(op[4:])} {value(parts[1])} {value(parts[0])})')
        else:
            raise ValueError('unsupported instruction '+op)
        visit(nxt[pc],env,flags,cond,seen)
    visit(addresses[0],dict(zip(('edi','esi'),args)),None,'true',set())
    need(result)
    return result


def queries(path):
    funcs=disassemble(path)
    out=['(set-logic QF_BV)','(declare-const p (_ BitVec 32))','(declare-const e (_ BitVec 32))']
    expected=bv(-1)
    for p,e,n in [(0,0,1),(1,1,2),(1,2,5),(2,3,3),(3,4,4),(3,5,5)]:
        expected=f'(ite (and (= p {bv(p)}) (= e {bv(e)})) {bv(n)} {expected})'
    for name,args,oracle in [('actor_terminal_drain_step',['p','e'],expected),('actor_terminal_drain_refundable',['p'],f'(ite (= p {bv(4)}) {bv(1)} {bv(0)})')]:
        ps=execute(funcs[name],args)
        coverage='(or '+' '.join(c for c,_ in ps)+')' if len(ps)>1 else ps[0][0]
        bad=[f'(and {c} (distinct {v} {oracle}))' for c,v in ps]
        out+=['(push)',f'(assert (or (not {coverage}) {" ".join(bad)}))','(check-sat)','(pop)']
    return '\n'.join(out)+'\n'


if __name__=='__main__':
    print(queries(sys.argv[1]),end='')
