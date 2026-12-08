// Fixture-specific pin prevents accidental cross-suite compiler selection.
export function selectDeliveryCompiler(env) {
  const dedicated = env.ATTOXP_DELIVERY_LLVM_COMPILER !== undefined || env.ATTOXP_DELIVERY_LLVM_COMPILER_SHA256 !== undefined;
  const compiler = dedicated ? env.ATTOXP_DELIVERY_LLVM_COMPILER : env.ORESLANG_LLVM_COMPILER;
  const compilerSha256 = dedicated ? env.ATTOXP_DELIVERY_LLVM_COMPILER_SHA256 : env.ORESLANG_LLVM_COMPILER_SHA256;
  if (typeof compiler !== "string" || !compiler.startsWith("/") || !/^[a-f0-9]{64}$/.test(compilerSha256 ?? "")) throw Error("missing or invalid compiler evidence");
  return {compiler, compilerSha256};
}
