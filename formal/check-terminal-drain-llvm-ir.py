"""Restricted straight-line/acyclic LLVM IR refinement checker; fail on unknown IR."""
import re
import subprocess
import sys
from pathlib import Path


def bv(n):
    return f'(_ bv{int(n) % 2**32} 32)'


def verify_ir(ir, name, args):
    matches = re.findall(r'^define [^\n]*\bi32 @' + name + r'\(([^\n]*)\)[^\n]*\{\n(.*?)^}', ir, re.M | re.S)
    assert len(matches) == 1, name
    signature, body = matches[0]
    assert signature == ', '.join(f'i32 noundef %{i}' for i in range(len(args))), signature
    body = '\n'.join(line.split(';')[0].strip() for line in body.splitlines())
    body = re.sub(r'\[\s*\n(.*?)\n\s*\]', lambda m: '[' + ' '.join(m[1].split()) + ']', body, flags=re.S)
    blocks = {str(len(args)): []}
    current = str(len(args))
    for line in body.splitlines():
        if not line: continue
        if re.fullmatch(r'\d+:', line):
            current = line[:-1]
            assert current not in blocks
            blocks[current] = []
        else: blocks[current].append(line)
    returns = []
    def visit(label, previous, env, cond, visited):
        assert label not in visited and label in blocks, 'cycle or bad label'
        env = env.copy()
        def val(v): return env[v] if v.startswith('%') else bv(v)
        def go(dst, predicate): visit(dst, label, env, f'(and {cond} {predicate})', visited | {label})
        for index, line in enumerate(blocks[label]):
            if m := re.fullmatch(r'(%\d+) = icmp eq i32 ([%\d-]+), ([%\d-]+)', line):
                env[m[1]] = f'(= {val(m[2])} {val(m[3])})'
            elif m := re.fullmatch(r'(%\d+) = select i1 (%\d+), i32 ([%\d-]+), i32 ([%\d-]+)', line):
                env[m[1]] = f'(ite {env[m[2]]} {val(m[3])} {val(m[4])})'
            elif m := re.fullmatch(r'(%\d+) = zext i1 (%\d+) to i32', line):
                env[m[1]] = f'(ite {env[m[2]]} {bv(1)} {bv(0)})'
            elif m := re.fullmatch(r'(%\d+) = phi i32 (.+)', line):
                assert index == 0, 'only one leading phi supported'
                incoming = re.findall(r'\[ ([%\d-]+), %(\d+) \]', m[2])
                assert ', '.join(f'[ {v}, %{p} ]' for v,p in incoming) == m[2]
                selected = [v for v,p in incoming if p == previous]
                assert len(selected) == 1
                env[m[1]] = val(selected[0])
            else:
                assert index == len(blocks[label])-1, line
                if m := re.fullmatch(r'switch i32 ([%\d-]+), label %(\d+) \[(.*?)\]', line):
                    pairs = re.findall(r'i32 (-?\d+), label %(\d+)', m[3])
                    assert ' '.join(f'i32 {n}, label %{dst}' for n,dst in pairs) == m[3].strip() and pairs
                    tests = [f'(= {val(m[1])} {bv(n)})' for n,_ in pairs]
                    for (_,dst),test in zip(pairs,tests): go(dst,test)
                    go(m[2], '(not (or ' + ' '.join(tests) + '))')
                elif m := re.fullmatch(r'br i1 (%\d+), label %(\d+), label %(\d+)', line):
                    go(m[2],env[m[1]]); go(m[3],f'(not {env[m[1]]})')
                elif m := re.fullmatch(r'br label %(\d+)', line): go(m[1],'true')
                elif m := re.fullmatch(r'ret i32 ([%\d-]+)', line): returns.append((cond,val(m[1])))
                else: raise ValueError('unsupported IR: '+line)
                return
        raise ValueError('missing terminator')
    visit(str(len(args)),None,{f'%{i}':v for i,v in enumerate(args)},'true',set())
    assert returns
    return returns


def queries(ir):
    out = ['(set-logic QF_BV)', '(declare-const p (_ BitVec 32))', '(declare-const e (_ BitVec 32))']
    expected = bv(-1)
    for p,e,n in [(0,0,1),(1,1,2),(1,2,5),(2,3,3),(3,4,4),(3,5,5)]:
        expected = f'(ite (and (= p {bv(p)}) (= e {bv(e)})) {bv(n)} {expected})'
    for name,args,oracle in [('actor_terminal_drain_step',['p','e'],expected),('actor_terminal_drain_refundable',['p'],f'(ite (= p {bv(4)}) {bv(1)} {bv(0)})')]:
        paths = verify_ir(ir,name,args)
        covered = '(or ' + ' '.join(c for c,_ in paths) + ')' if len(paths)>1 else paths[0][0]
        bad = [f'(and {c} (distinct {v} {oracle}))' for c,v in paths]
        out += ['(push)',f'(assert (or (not {covered}) {" ".join(bad)}))','(check-sat)','(pop)']
    return '\n'.join(out)+'\n'


if __name__ == '__main__':
    ir = Path(sys.argv[1]).read_text()
    print(queries(ir),end='')
