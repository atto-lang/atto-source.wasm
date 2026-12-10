"""Restricted AArch64 object refinement for the two pure drain reducer exports."""
import re
import subprocess
import sys


def need(ok):
    if not ok:
        raise ValueError('unsupported AArch64 object or instruction')


def bv(n):
    return f'(_ bv{n % 2**32} 32)'


def disassemble(path):
    reloc = subprocess.check_output(['readelf', '-rW', path], text=True)
    need(all(s == '.rela.eh_frame' for s in re.findall(r"Relocation section '([^']+)'", reloc)))
    raw = subprocess.check_output(['llvm-objdump', '-d', '--no-show-raw-insn', path], text=True)
    need('file format elf64-littleaarch64' in raw)
    funcs = {}
    current = None
    for line in raw.splitlines():
        if m := re.fullmatch(r'[0-9a-f]+ <([^>]+)>:', line):
            current = m[1]
            need(current not in funcs)
            funcs[current] = {}
        elif m := re.fullmatch(r'\s*([0-9a-f]+):\s+([a-z][a-z0-9.]*)\s*(.*?)\s*', line.split('//')[0].rstrip()):
            need(current is not None)
            addr = int(m[1], 16)
            need(addr not in funcs[current])
            funcs[current][addr] = (m[2], m[3])
        elif re.match(r'\s*[0-9a-f]+:', line):
            raise ValueError('unparsed instruction')
    need(set(funcs) == {'actor_terminal_drain_step', 'actor_terminal_drain_refundable'})
    return funcs


def execute(code, args):
    result = []
    def visit(pc, env, flags, cond, seen):
        need(pc in code and pc not in seen)
        seen = seen | {pc}
        env = env.copy()
        op, operand = code[pc]
        parts = [x.strip() for x in operand.split(',')]
        def value(s):
            if s == 'wzr': return bv(0)
            if re.fullmatch(r'w(?:[0-9]|[12][0-9]|30)', s): return env[s]
            need(re.fullmatch(r'#-?(?:0x[0-9a-f]+|[0-9]+)', s))
            return bv(int(s[1:], 0))
        def put(r, v):
            need(re.fullmatch(r'w(?:[0-9]|[12][0-9]|30)', r))
            env[r] = v
        def pred(s):
            need(flags is not None)
            a, b = flags
            if s == 'eq': return f'(= {a} {b})'
            if s == 'ne': return f'(distinct {a} {b})'
            if s == 'gt': return f'(bvsgt {a} {b})'
            raise ValueError('unsupported condition '+s)
        def branch(s, c):
            m = re.fullmatch(r'0x([0-9a-f]+) <[^>]+>', s)
            need(m is not None)
            visit(int(m[1], 16), env, flags, f'(and {cond} {c})', seen)
            visit(pc+4, env, flags, f'(and {cond} (not {c}))', seen)
        if op == 'ret':
            need(not operand)
            result.append((cond, env['w0'])); return
        if op.startswith('b.'):
            need(len(parts)==1); branch(parts[0], pred(op[2:])); return
        if op in ('cbz','cbnz'):
            need(len(parts)==2)
            c = f'(= {value(parts[0])} {bv(0)})'
            branch(parts[1], c if op=='cbz' else f'(not {c})'); return
        if op == 'cmp':
            need(len(parts)==2); flags=tuple(map(value,parts))
        elif op == 'mov':
            need(len(parts)==2); put(parts[0],value(parts[1]))
        elif op in ('csel','csinv'):
            need(len(parts)==4)
            a,b=value(parts[1]),value(parts[2])
            if op=='csinv': b=f'(bvnot {b})'
            put(parts[0],f'(ite {pred(parts[3])} {a} {b})')
        elif op == 'cset':
            need(len(parts)==2); put(parts[0],f'(ite {pred(parts[1])} {bv(1)} {bv(0)})')
        else:
            raise ValueError('unsupported instruction '+op)
        visit(pc+4,env,flags,cond,seen)
    need(code)
    visit(min(code),dict(zip(('w0','w1'),args)),None,'true',set())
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
