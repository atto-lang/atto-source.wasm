/* HOST_REFERENCE_WASM: numeric validation, not authenticated token issuance. */
typedef unsigned long long u64;
__attribute__((export_name("validate"))) int validate(u64 domain,u64 epoch,u64 generation,u64 owner,u64 phase,u64 caller_epoch,u64 rd,u64 re,u64 rg,u64 ro,u64 rp,u64 ce){
    return domain!=0 && epoch!=0 && generation!=0 && owner!=0 && phase>=1 && phase<=3 && caller_epoch==epoch && rd==domain && re==epoch && rg==generation && ro==owner && rp==phase && ce==caller_epoch;
}
__attribute__((export_name("advance"))) u64 advance(u64 generation){return generation==~(u64)0?0:generation+1;}
