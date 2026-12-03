import {solveLifetimeRegionsV1} from '../src/lifetime-regions-v1.mjs';
function exercise(solve) {
  let cases = 0, feasible = 0, rejected = 0, assignmentChecks = 0;
  const require = (ok, message) => { if (!ok) throw Error(message); };
  // Exhaustively enumerate all directed non-self edge subsets and all
  // required/allowed masks for 3 regions × 2 points. The independent oracle
  // enumerates every possible assignment, not a propagation algorithm.
  const pairs = [[0,1],[0,2],[1,0],[1,2],[2,0],[2,1]];
  const masks = Array.from({length:64}, (_, i) => [i&3,(i>>2)&3,(i>>4)&3]);
  const sub = (a,b) => (a&b)===a;
  for (let g = 0; g < 64; g++) {
    const edges = pairs.filter((_,i) => g & (1<<i));
    const candidates = masks.filter(a => edges.every(([x,y])=>sub(a[y],a[x])));
    for (const r of masks) for (const u of masks) {
      let least = null;
      for (const a of candidates) {
        assignmentChecks++;
        if (!a.every((v,i)=>sub(r[i],v)&&sub(v,u[i]))) continue;
        least = least === null ? a.slice() : least.map((x,i)=>x&a[i]);
      }
      const v = r.map((x,i)=>({required:BigInt(x),allowed:BigInt(u[i])}));
      const got = solve(2,v,edges);
      require(got===null ? least===null :
        least!==null&&got.every((x,i)=>x===BigInt(least[i])),
        "independent enumeration disagrees");
      cases++;
      if (got===null) rejected++; else feasible++;
    }
  }
  const high=1n<<63n, all=(1n<<64n)-1n;
  const chain=Array.from({length:64},(_,i)=>({required:i===63?high:0n,allowed:all}));
  const edges=Array.from({length:63},(_,i)=>[i,i+1]);
  const result=solve(64,chain,edges);
  require(result.every(x=>x===high),"full-depth chain and bit 63");
  require(solve(64,chain,[...edges,[63,0]]).every(x=>x===high),"cycle");
  require(solve(64,chain.map((x,i)=>i===0?{...x,allowed:0n}:x),edges)===null,"transitive conflict");
  require(chain[0].required===0n,"input mutated");
  require(Object.isFrozen(result),"mutable result");
  const good=[{required:1n,allowed:1n}];
  const malformed=[
    [0,good,[]],[65,good,[]],[1,[],[]],[1,Array(65).fill(good[0]),[]],
    [1,[{required:2n,allowed:2n}],[]],[1,[{required:-1n,allowed:1n}],[]],
    [1,[{required:1,allowed:1n}],[]],[1,Array(1),[]],[1,good,[[0,1]]],
    [1,good,[[0,-1]]],[1,good,[[0,0.5]]],[1,good,[Array(2)]],
    [1,good,Array(4097).fill([0,0])]
  ];
  for (const args of malformed) {
    let denied=false;try{solve(...args)}catch(e){denied=e instanceof RangeError}
    require(denied,"malformed input admitted");
  }
  return {cases,feasible,rejected,assignmentChecks,malformed:malformed.length,chainChecks:5};
}
console.log(JSON.stringify(exercise(solveLifetimeRegionsV1)));
