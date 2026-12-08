// Host compiler region-constraint primitive; not yet wired to source/MIR admission.
export function solveLifetimeRegionsV1(pointCount, variables, outlives) {
  // Compiler-owned, already resolved region facts only. No source or runtime authority.
  if (!Number.isInteger(pointCount) || pointCount < 1 || pointCount > 64 ||
      !Array.isArray(variables) || variables.length < 1 || variables.length > 64 ||
      !Array.isArray(outlives) || outlives.length > 4096) {
    throw new RangeError("E_LIFETIME_REGION_INPUT");
  }
  const n = variables.length, mask = (1n << BigInt(pointCount)) - 1n;
  const region = [], allowed = [];
  for (let i = 0; i < n; i++) {
    const v = variables[i];
    if (!v || typeof v.required !== "bigint" || typeof v.allowed !== "bigint" ||
        v.required < 0n || v.allowed < 0n || v.required > mask || v.allowed > mask) {
      throw new RangeError("E_LIFETIME_REGION_INPUT");
    }
    region.push(v.required);
    allowed.push(v.allowed);
  }
  const edges = [];
  for (let i = 0; i < outlives.length; i++) {
    const edge = outlives[i];
    if (!Array.isArray(edge) || edge.length !== 2 ||
        !edge.every(x => Number.isInteger(x) && x >= 0 && x < n) ||
        !Number.isInteger(edge[0]) || !Number.isInteger(edge[1])) {
      throw new RangeError("E_LIFETIME_REGION_INPUT");
    }
    edges.push([edge[0], edge[1]]);
  }
  const exceeds = i => (region[i] & ~allowed[i]) !== 0n;
  if (region.some((_, i) => exceeds(i))) return null;
  for (let pass = 0; pass < n; pass++) {
    let changed = false;
    for (const [longer, shorter] of edges) {
      const next = region[longer] | region[shorter];
      if (next === region[longer]) continue;
      region[longer] = next;
      if (exceeds(longer)) return null;
      changed = true;
    }
    if (!changed) return Object.freeze(region);
  }
  throw new Error("E_LIFETIME_REGION_NONCONVERGENT");
}
