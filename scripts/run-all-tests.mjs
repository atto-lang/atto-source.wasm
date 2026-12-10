// Source-owned test dispatcher. Compiled tests require a real module path.
import {readdirSync, mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const compiled = [
  "tests/actor-terminal-drain-wasm.test.mjs",
  "tests/supervisor-stop-terminal-drain.test.mjs",
  "tests/supervisor-stop-drain-fixedpoint.test.mjs",
  "tests/supervisor-stop-physical-receipt.test.mjs",
  "tests/supervisor-stop-node-worker.test.mjs"
];
function partition(all,compiled){
 const unique=new Set(all);
 if(unique.size!==all.length)throw Error("duplicate discovered tests");
 for(const file of compiled)if(!unique.has(file))throw Error("required compiled test missing: "+file);
 const special=new Set(compiled);
 if(special.size!==compiled.length)throw Error("duplicate compiled test");
 return {ordinary:all.filter(file=>!special.has(file)),compiled:[...compiled]};
}

const all = ["tests", "src"].flatMap(dir =>
  readdirSync(join(root, dir), {withFileTypes:true})
    .filter(entry => entry.isFile() && entry.name.endsWith(".test.mjs"))
    .map(entry => dir + "/" + entry.name)
).sort();
const plan = partition(all, compiled);
if (!plan.ordinary.length) throw Error("no ordinary tests discovered");
let failures = 0;
function run(label, command, args) {
  console.log("ATTO_TEST_DISPATCH " + label);
  const result = spawnSync(command, args, {cwd:root, stdio:"inherit"});
  if (result.error || result.signal || result.status !== 0) {
    console.error("ATTO_TEST_FAILED " + label, result.error ?? result.signal ?? result.status);
    failures++;
    return false;
  }
  return true;
}
const dir = mkdtempSync(join(tmpdir(), "atto-drain-tests-"));
try {
  const module = join(dir, "drain.wasm");
  const built = run("compile terminal drain", "clang", [
    "--target=wasm32-unknown-unknown", "-std=c17", "-Wall", "-Wextra", "-Werror",
    "-O2", "-nostdlib", "-Wl,--no-entry", "-Wl,--export=actor_terminal_drain_step",
    "-Wl,--export=actor_terminal_drain_refundable",
    "runtime/actor_terminal_drain.c", "-o", module
  ]);
  if (built) {
    for (const file of plan.compiled) run(file, process.execPath, [file, module]);
  } else {
    console.error("ATTO_TEST_NOT_EXECUTED compiled drain tests: compiler failure");
  }
  run("ordinary tests", process.execPath, ["--test", ...plan.ordinary]);
} finally {
  rmSync(dir, {recursive:true, force:true});
}
if (failures) process.exitCode = 1;
