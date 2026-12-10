/* HOST_REFERENCE_WASM: quota observation, not compiler or allocator execution. */
typedef unsigned long long u64;
__attribute__((export_name("quota"))) int quota(u64 cap,u64 used,u64 bytes,u64 request){
    if(used>cap||bytes>used||bytes==0)return -1;
    return (request<=cap-used?1:0)|(request<=cap-(used-bytes)?2:0);
}
