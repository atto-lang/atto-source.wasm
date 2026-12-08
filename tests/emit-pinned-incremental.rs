//! Test producer compiled against an exact upstream Rust source checkout.
use atto_compiler::incremental::IncrementalCompiler;
use atto_compiler::linker::{compile_linked,LinkUnit};
use std::{fs,path::Path};
fn main(){
 let args:Vec<_>=std::env::args().collect();
 assert_eq!(args.len(),3);
 let fixtures=Path::new(&args[1]);let out=Path::new(&args[2]);
 let root=fs::read_to_string(fixtures.join("main.atto")).unwrap();
 let math=fs::read_to_string(fixtures.join("math.atto")).unwrap();
 let edit=fs::read_to_string(fixtures.join("math-edited.atto")).unwrap();
 let units=|m| [LinkUnit{path:"src/main.atto",package:"web.application",source:root.as_str()},LinkUnit{path:"src/math.atto",package:"web.application",source:m}];
 let mut cache=IncrementalCompiler::default();
 for (name,m) in [("cold",math.as_str()),("warm",math.as_str()),("edit",edit.as_str()),("rollback",math.as_str())]{
  let graph=units(m);let actual=cache.compile("src/main.atto",&graph).unwrap();
  assert_eq!(actual,compile_linked("src/main.atto",&graph).unwrap());
  fs::write(out.join(format!("{name}.wasm")),actual).unwrap();
 }
 assert_eq!((cache.stats().hits,cache.stats().misses),(2,2));
 println!("ACTUAL_COMPILER_CACHE hits=2 misses=2");
}
