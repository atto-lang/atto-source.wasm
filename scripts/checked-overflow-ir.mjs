/**
 * Conservative IR-shape gate for experimental pure signed-i64 Wasm fixtures.
 * Applied to the exact compiler IR before Clang receives it. Not a full
 * LLVM verifier, owner/actor safety proof, or substitute for guest execution.
 */
const OPS=new Set(["sadd","ssub","smul"]);

// Only numeric-specific frontend admission errors can count as an overflow
// rejection. Generic "oreslang-llvmc:" setup, syntax or CLI errors cannot.
export function isSignedI64OverflowDiagnostic(error) {
  const diagnostic=String(error?.message || error);
  const line=/\boreslang-llvmc:\s*([^\r\n]*)/i.exec(diagnostic)?.[1];
  if(!line || /(?:no such file|not found|failed to (?:open|read)|unknown (?:option|flag)|unsupported target)/i.test(line))
    return false;
  // "overflow.ores" is a filename, not an arithmetic overflow diagnosis.
  return /(?:\boverflow\b(?![.\/_-])|out[- ]of[- ](?:range|bounds)|invalid[- ]i64)/i.test(line);
}
const PAIR=/^\s*(%[A-Za-z_.$][A-Za-z_0-9.$]*)\s*=\s*call\s+\{\s*i64\s*,\s*i1\s*\}\s+@llvm\.(sadd|ssub|smul)\.with\.overflow\.i64\s*\(/gm;
const FLAG=/^\s*(%[A-Za-z_.$][A-Za-z_0-9.$]*)\s*=\s*extractvalue\s+\{\s*i64\s*,\s*i1\s*\}\s+(%[A-Za-z_.$][A-Za-z_0-9.$]*)\s*,\s*1\b/gm;
const GUARD=/^\s*br\s+i1\s+(%[A-Za-z_.$][A-Za-z_0-9.$]*)\s*,\s*label\s+%(i64\.overflow\.trap(?:\.\d+)?)\s*,\s*label\s+%i64\.checked\.continue(?:\.\d+)?\b/gm;
const TRAP=/\bcall\s+void\s+@llvm\.trap\s*\(\s*\)/g;
const FAILURE=/^\s*(i64\.overflow\.trap(?:\.\d+)?):\s*(?:;[^\n]*)?\n\s*call\s+void\s+@llvm\.trap\s*\(\s*\)\s*\n\s*unreachable\b/gm;


// Explicitly limited two-i64 direct-return call profile. Validate every
// instruction, including parameter spills and the entire checked block chain.
// No arbitrary call graph, phi, memory aliases, indirect calls or dead blocks.
// This is an IR shape + concrete input witness, NOT general LLVM verification.
function assertDirectCheckedCall(ir,mainBody,operation) {
  const deny=()=>{throw Error("checked overflow IR lacks required signed-i64 overflow intrinsic "+operation+" in admitted direct-call witness");};
  const SSA="%[A-Za-z_0-9.$]+", NAME="[A-Za-z_.$][A-Za-z_0-9.$]*", INT="-?(?:0|[1-9][0-9]*)";
  const MIN=-(1n<<63n),MAX=(1n<<63n)-1n;
  const lines=s=>s.split("\n").map(x=>x.replace(/;.*$/,"").trim()).filter(Boolean);
  const m=lines(mainBody);
  if(![3,11].includes(m.length)||m[0]!=="entry:")deny();
  // LLVM may lower a negative literal to one checked constant subtraction.
  // Validate the full prefix and its normal continuation before using its value.
  const prefix=new Map();
  if(m.length===11){
    const p=new RegExp("^("+SSA+") = call \\{ i64, i1 \\} @llvm\\.ssub\\.with\\.overflow\\.i64\\(i64 0, i64 ("+INT+")\\)$").exec(m[1]);
    if(!p)deny();
    const literal=BigInt(p[2]), exact=-literal;
    if(literal<0n||literal>MAX||exact<MIN||exact>MAX)deny();
    const ex=new RegExp("^("+SSA+") = extractvalue \\{ i64, i1 \\} ("+SSA+"), ([01])$");
    const v=ex.exec(m[2]),flag=ex.exec(m[3]);
    const b=new RegExp("^br i1 ("+SSA+"), label %("+NAME+"), label %("+NAME+")$").exec(m[4]);
    if(!v||!flag||!b||v[2]!==p[1]||flag[2]!==p[1]||v[3]!=="0"||flag[3]!=="1"||b[1]!==flag[1]||
       new Set([p[1],v[1],flag[1]]).size!==3||new Set(["entry",b[2],b[3]]).size!==3||
       m[5]!==b[2]+":"||m[6]!=="call void @llvm.trap()"||m[7]!=="unreachable"||m[8]!==b[3]+":")deny();
    prefix.set(v[1],exact);
    prefix.set(p[1],null);prefix.set(flag[1],null);
  }
  const call=new RegExp("^("+SSA+") = call i64 @("+NAME+")\\(i64 ("+INT+"|"+SSA+"), i64 ("+INT+"|"+SSA+")\\)$").exec(m.at(-2));
  if(!call||call[2]==="main"||m.at(-1)!=="ret i64 "+call[1]||prefix.has(call[1]))deny();
  const args=call.slice(3).map(x=>{if(x.startsWith("%")){if(typeof prefix.get(x)!=="bigint")deny();return prefix.get(x);}return BigInt(x);});
  if(args.some(x=>x<MIN||x>MAX)||prefix.size&&!call.slice(3).some(x=>typeof prefix.get(x)==="bigint"))deny();
  const defs=[...ir.matchAll(/^define[^\n]*\{\s*\n([\s\S]*?)^\}[ \t]*$/gm)];
  if(defs.length!==2||[...ir.matchAll(/^define\b/gm)].length!==2)deny();
  const header=new RegExp("^define[ \\t]+(?:(?:internal|private)[ \\t]+)?i64[ \\t]+@"+call[2].replace(/[.*+?^$(){}|[\]\\]/g,"\\/** Require an intrinsic's overflow flag")+"\\(i64 ("+SSA+"), i64 ("+SSA+")\\)(?:[ \\t]+#[0-9]+)?[ \\t]*\\{");
  const helpers=defs.map(x=>[header.exec(x[0]),x[1]]).filter(x=>x[0]);
  if(helpers.length!==1)deny();
  const [sig,body]=helpers[0], l=lines(body);
  if(sig[1]===sig[2]||l[0]!=="entry:"||l.length>128)deny();
  const values=new Map([[sig[1],args[0]],[sig[2],args[1]]]),used=new Set(values.keys()),slots=new Map(),stored=new Set(),labels=new Set(["entry"]);
  const put=(id,v)=>{if(used.has(id))deny();used.add(id);values.set(id,v);};
  const operand=s=>{if(values.has(s))return values.get(s);if(!new RegExp("^"+INT+"$").test(s))deny();const v=BigInt(s);if(v<MIN||v>MAX)deny();return v;};
  const alloc=new RegExp("^("+SSA+") = alloca i64(?:, align [0-9]+)?$");
  const store=new RegExp("^store i64 ("+SSA+"), (?:ptr|i64\\*) ("+SSA+")(?:, align [0-9]+)?$");
  const load=new RegExp("^("+SSA+") = load i64, (?:ptr|i64\\*) ("+SSA+")(?:, align [0-9]+)?$");
  const pair=new RegExp("^("+SSA+") = call \\{ i64, i1 \\} @llvm\\.(sadd|ssub|smul)\\.with\\.overflow\\.i64\\(i64 ("+SSA+"|"+INT+"), i64 ("+SSA+"|"+INT+")\\)$");
  const extract=new RegExp("^("+SSA+") = extractvalue \\{ i64, i1 \\} ("+SSA+"), ([01])$");
  const branch=new RegExp("^br i1 ("+SSA+"), label %("+NAME+"), label %("+NAME+")$");
  let i=1,firstFault=null,last=null,ops=0;
  while(i<l.length){
    let a;
    if((a=alloc.exec(l[i]))){
      if(ops||used.has(a[1])||slots.size>=2)deny();used.add(a[1]);slots.set(a[1],null);i++;continue;
    }
    if((a=store.exec(l[i]))){
      if(ops||!slots.has(a[2])||stored.has(a[2])||![sig[1],sig[2]].includes(a[1]))deny();
      slots.set(a[2],operand(a[1]));stored.add(a[2]);i++;continue;
    }
    if((a=load.exec(l[i]))){
      if(!stored.has(a[2]))deny();put(a[1],slots.get(a[2]));i++;continue;
    }
    if((a=pair.exec(l[i]))){
      if(++ops>16||used.has(a[1]))deny();used.add(a[1]);
      const x=operand(a[3]),y=operand(a[4]);
      const exact=a[2]==="sadd"?x+y:a[2]==="ssub"?x-y:x*y;
      if(firstFault===null&&(exact<MIN||exact>MAX))firstFault=a[2];
      const v=extract.exec(l[i+1]||""),f=extract.exec(l[i+2]||""),b=branch.exec(l[i+3]||"");
      if(!v||!f||!b||v[2]!==a[1]||f[2]!==a[1]||v[3]!=="0"||f[3]!=="1"||b[1]!==f[1]||b[2]===b[3]||labels.has(b[2])||labels.has(b[3]))deny();
      put(v[1],BigInt.asIntN(64,exact));
      if(used.has(f[1]))deny();used.add(f[1]);labels.add(b[2]);labels.add(b[3]);
      if(l[i+4]!==b[2]+":"||l[i+5]!=="call void @llvm.trap()"||l[i+6]!=="unreachable"||l[i+7]!==b[3]+":")deny();
      last=v[1];i+=8;continue;
    }
    if(last!==null&&l[i]==="ret i64 "+last&&i===l.length-1&&firstFault===operation)return;
    deny();
  }
  deny();
}

/** Require an intrinsic's overflow flag to branch to the actual trap block.
 * Reject other traps/unreachable: a generic Wasm.RuntimeError is not proof.
 */
export function assertCheckedOverflowIr(ir,operation){
  if(typeof ir!=="string"||ir.length>2*1024*1024)
    throw Error("invalid checked overflow LLVM IR");
  if(!OPS.has(operation))
    throw Error("unsupported checked overflow operation");
  if(!/^\s*target triple = "wasm32-[^"\n]+"\s*$/m.test(ir))
    throw Error("checked overflow IR lacks real wasm32 target triple");
  // Only the reviewed i64 guest entrypoint can justify an overflow trap.
  // A valid-looking checked helper elsewhere in the module is not proof
  // that main performs any checked arithmetic.
  const entries=[...ir.matchAll(/^define[ \t]+i64[ \t]+@main[ \t]*\([ \t]*\)[^\n{]*\{[^\n]*\n([\s\S]*?)^\}[ \t]*$/gm)];
  if(entries.length!==1)
    throw Error("checked overflow IR requires exactly one i64 guest main body");
  const body=entries[0][1];
  const pairs=[...body.matchAll(PAIR)];
  const pairOps=new Map(pairs.map(match=>[match[1],match[2]]));
  if(/^\s*%[A-Za-z_0-9.$]+\s*=\s*call\s+i64\s+@/m.test(body)||![...pairOps.values()].includes(operation))
    return assertDirectCheckedCall(ir,body,operation);
  const flags=new Map([...body.matchAll(FLAG)]
    .filter(match=>pairOps.has(match[2])).map(match=>[match[1],match[2]]));
  const guards=[...body.matchAll(GUARD)];
  const traps=[...body.matchAll(TRAP)];
  const failures=[...body.matchAll(FAILURE)];
  const names=new Set(failures.map(match=>match[1]));
  if(!flags.size||!guards.length||!traps.length||
     guards.length!==traps.length||failures.length!==traps.length||
     new Set(guards.map(match=>match[2])).size!==guards.length||
     guards.some(match=>!flags.has(match[1])||!names.has(match[2])) ||
     !guards.some(match=>pairOps.get(flags.get(match[1]))===operation))
    throw Error("checked overflow IR lacks complete operation-specific flag-derived conditional trap path");
  const unreachable=[...body.matchAll(/^\s*unreachable\b/gm)];
  if(unreachable.length!==failures.length)
    throw Error("checked overflow IR contains unrelated unreachable control flow");
}
