import {readFileSync} from 'node:fs';
const {instance} = await WebAssembly.instantiate(readFileSync(process.argv[2]));
const admit = instance.exports.admit;
const seq = [0n,1n,2n,(1n<<53n)-1n,1n<<53n,(1n<<53n)+1n,(1n<<63n)-1n,1n<<63n,(1n<<64n)-1n];
let cases=0, advances=0, replays=0;
for(let a=0;a<5;a++)for(let b=0;b<5;b++)for(let auth=0;auth<2;auth++)for(let same=0;same<2;same++)for(let i=0;i<seq.length;i++)for(let j=0;j<seq.length;j++){
 const expected=!auth||!same||j===0?0:i===j&&a===b&&a>=2?2:j>i&&(a===1&&b>=2||a===2&&b>=3)?1:0;
 const actual=admit(auth,same,a,b,seq[i],seq[j]);
 if(actual!==expected)throw Error(`admission mismatch ${a},${b},${auth},${same},${i},${j}`);
 cases++;if(actual===1)advances++;if(actual===2)replays++;
}
console.log(JSON.stringify({cases,advances,replays,rejected:cases-advances-replays}));
