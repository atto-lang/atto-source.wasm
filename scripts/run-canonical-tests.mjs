// Run every canonical test once; five tests require a compiled reducer argument.
// No missing fixture is considered a success. The separately required LLVM
// compiler evidence remains mandatory for the AttoXP delivery test.
import { readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const required = [
  "tests/actor-terminal-drain-wasm.test.mjs",
  "tests/supervisor-stop-drain-fixedpoint.test.mjs",
  "tests/supervisor-stop-node-worker.test.mjs",
  "tests/supervisor-stop-physical-receipt.test.mjs",
  "tests/supervisor-stop-terminal-drain.test.mjs"
];
function partition(discovered, required) {
  const sorted=[...discovered].sort(), needed=new Set(required);
  if(new Set(sorted).size!==sorted.length||needed.size!==required.length)throw new Error("duplicate test path");
  for(const path of needed)if(!sorted.includes(path))throw new Error("required compiled fixture test missing: "+path);
  return {ordinary:sorted.filter(path=>!needed.has(path)),compiled:sorted.filter(path=>needed.has(path))};
}
const discovered = ["tests","src"].flatMap(dir =>
  readdirSync(join(root,dir), {withFileTypes:true})
    .filter(entry => entry.isFile() && entry.name.endsWith(".test.mjs"))
    .map(entry => dir + "/" + entry.name));
const plan = partition(discovered, required);
let failed = false;
function run(executable,args) {
  const result = spawnSync(executable,args,{cwd:root,stdio:"inherit"});
  if (result.error || result.status !== 0) {
    console.error("test command failed:",executable,JSON.stringify(args),result.error?.message ?? result.signal ?? result.status);
    failed = true;
    return false;
  }
  return true;
}
const scratch = mkdtempSync(join(tmpdir(),"atto-drain-tests-"));
try {
  const wasm = join(scratch,"drain.wasm");
  const built = run("clang",["--target=wasm32-unknown-unknown","-std=c17","-Wall","-Wextra","-Werror","-O2","-nostdlib","-Wl,--no-entry","-Wl,--export=actor_terminal_drain_step","-Wl,--export=actor_terminal_drain_refundable","runtime/actor_terminal_drain.c","-o",wasm]);
  if (built) {
    for (const path of plan.compiled) run(process.execPath,[path,wasm]);
  } else {
    console.error("NOT_EXECUTED: compiled reducer fixture tests",plan.compiled);
  }
  if (plan.ordinary.length === 0) throw new Error("ordinary test suite missing");
  run(process.execPath,["--test",...plan.ordinary]);
} finally {
  rmSync(scratch,{recursive:true,force:true});
}
if (failed) process.exitCode = 1;
