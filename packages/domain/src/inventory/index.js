export function isInventoryScope(scope) {
  return scope === 'project' || scope === 'user';
}

const collections = new Set(['skills', 'agents', 'instructions']);

// `lockIssue` says what is not supported, for a client that words it itself.
function unsupportedInventory(code, lockIssue) {
  return Object.assign(new Error('Invalid installation lock structure'), { code, lockIssue });
}

function unknownCollections(catalog) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) return [];
  return Object.keys(catalog).filter((name) => !collections.has(name));
}

/** Refuses an inventory from a newer CLI: it must be neither read in part nor rewritten. */
export function assertSupportedInventory({ lock_version: version, sources }) {
  if (Number.isSafeInteger(version) && version > 1) {
    throw unsupportedInventory('UNSUPPORTED_INVENTORY_VERSION', { type: 'version', version });
  }
  const [collection] = Object.values(sources ?? {}).flatMap(unknownCollections);
  if (collection !== undefined) {
    throw unsupportedInventory('UNSUPPORTED_RESOURCE_KIND', { type: 'collection', collection });
  }
}

export function toInventoryItems(entries) {
  return entries
    .filter((entry) => entry.isDirectory)
    .map(({ name }) => name)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
