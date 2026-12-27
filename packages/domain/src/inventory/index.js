export function isInventoryScope(scope) {
  return scope === 'project' || scope === 'user';
}

const collections = new Set(['skills', 'agents', 'instructions']);

function unsupportedInventory(code) {
  return Object.assign(new Error('Invalid installation lock structure'), { code });
}

function hasUnknownCollection(catalog) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) return false;
  return Object.keys(catalog).some((name) => !collections.has(name));
}

/** Refuses an inventory from a newer CLI: it must be neither read in part nor rewritten. */
export function assertSupportedInventory({ lock_version: version, sources }) {
  if (Number.isSafeInteger(version) && version > 1) throw unsupportedInventory('UNSUPPORTED_INVENTORY_VERSION');
  if (Object.values(sources ?? {}).some(hasUnknownCollection)) throw unsupportedInventory('UNSUPPORTED_RESOURCE_KIND');
}

export function toInventoryItems(entries) {
  return entries
    .filter((entry) => entry.isDirectory)
    .map(({ name }) => name)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
