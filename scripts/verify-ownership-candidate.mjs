#!/usr/bin/env node
// Candidate compiler initialization and compile calls run outside this process.
import {fileURLToPath} from 'node:url';
import {runBoundedOwnershipChild} from './bounded-ownership-child.mjs';
const args=process.argv.slice(2);
if(args.length!==2||!(/^[a-f0-9]{64}$/).test(args[1])){
  console.error('Usage: node scripts/verify-ownership-candidate.mjs <candidate-compiler.wasm> <expected-sha256>');
  process.exitCode=1;
}else{
  const result=await runBoundedOwnershipChild(fileURLToPath(new URL('./verify-ownership-candidate-core.mjs',import.meta.url)),args);
  if(!result.ok){
    console.error('OWNERSHIP_CANDIDATE_NOT_QUALIFIED: '+result.reason+' '+result.stderr);
    process.exitCode=1;
  }else{
    process.stdout.write(result.stdout);
    if(result.stderr)process.stderr.write(result.stderr);
  }
}
