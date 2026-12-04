/**
 * Trusted embedder helper, not guest admission or a sandbox.
 * No ambient global lookup or guest-selected JavaScript module loading.
 * Bind only explicit function grants and immutable i64 snapshots.
 */
export function linkScalarHostImports(module, grants) {
  if (!(module instanceof WebAssembly.Module) || !Array.isArray(grants))
    throw new TypeError('E_HOST_LINK: module and explicit grants required');
  const imports = Object.create(null);
  const used = new Set();
  const offered = new Map();
  const key = (namespace, name) => JSON.stringify([namespace, name]);
  for (const {namespace, name, kind, value} of grants) {
    if (typeof namespace !== 'string' || typeof name !== 'string' ||
        !namespace || !name || !['function', 'global'].includes(kind))
      throw new TypeError('E_HOST_LINK: invalid grant');
    const id = key(namespace, name);
    if (offered.has(id)) throw new TypeError('E_HOST_LINK: duplicate grant');
    if (kind === 'function' ? typeof value !== 'function' :
        typeof value !== 'bigint' || value < -(1n << 63n) || value >= (1n << 63n))
      throw new TypeError('E_HOST_LINK: invalid grant value');
    offered.set(id, {kind, value});
  }
  for (const entry of WebAssembly.Module.imports(module)) {
    const id = key(entry.module, entry.name);
    const grant = offered.get(id);
    if (!grant || grant.kind !== entry.kind || used.has(id))
      throw new TypeError('E_HOST_LINK: missing, duplicate or mismatched import');
    used.add(id);
    const namespace = imports[entry.module] ??= Object.create(null);
    namespace[entry.name] = grant.kind === 'global'
      ? new WebAssembly.Global({value: 'i64', mutable: false}, grant.value)
      : grant.value;
  }
  if (used.size !== offered.size) throw new TypeError('E_HOST_LINK: unused grant');
  for (const namespace of Object.values(imports)) Object.freeze(namespace);
  return Object.freeze(imports);
}
