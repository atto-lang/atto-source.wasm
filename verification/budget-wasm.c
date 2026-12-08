/* HOST-REFERENCE WASM: unsigned 64-bit accounting; not Atto guest compilation. */
typedef unsigned long long u64;
__attribute__((export_name("admit"))) int admit(u64 used,u64 cap,u64 n){return used<=cap && n<=cap-used;}
__attribute__((export_name("reserve"))) u64 reserve(u64 used,u64 cap,u64 n){return admit(used,cap,n)?used+n:used;}
__attribute__((export_name("move_ok"))) int move_ok(u64 from,u64 to,u64 cap,u64 n){return n<=from && admit(to,cap,n);}
__attribute__((export_name("move_from"))) u64 move_from(u64 from,u64 to,u64 cap,u64 n){return move_ok(from,to,cap,n)?from-n:from;}
__attribute__((export_name("move_to"))) u64 move_to(u64 from,u64 to,u64 cap,u64 n){return move_ok(from,to,cap,n)?to+n:to;}
