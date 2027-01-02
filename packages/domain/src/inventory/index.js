export { isInstallationInventory } from './lock.js';

export function isInventoryScope(scope) {
  return scope === 'project' || scope === 'user';
}

const isHiddenName = (name) => name.startsWith('.');

/**
 * Whether a directory belongs to a client and not to the user: it is hidden, or in a hidden one, below the folder where
 * the client finds its resources, as `.claude/skills/.trash`. No identifier that Kitia installs starts with a dot.
 */
export function isClientInternalDirectory(path) {
  const names = path.split('/');
  const resources = names.findIndex((name) => !isHiddenName(name));
  return names.slice(resources + 1).some(isHiddenName);
}

const collections = new Set(['skills', 'agents', 'instructions']);

// `lockIssue` says what is not supported, for a client that words it itself.
function unsupportedInventory(code, reason, lockIssue) {
  const message = `${reason} Use a compatible version of Kitia; do not rewrite the inventory.`;
  return Object.assign(new Error(message), { code, lockIssue });
}

function unknownCollections(catalog) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) return [];
  return Object.keys(catalog).filter((name) => !collections.has(name));
}

/** Refuses an inventory from a newer CLI: it must be neither read in part nor rewritten. */
export function assertSupportedInventory({ lock_version: version, sources }) {
  if (Number.isSafeInteger(version) && version > 1) {
    const reason = `Installation inventory version ${version} is not supported by this CLI (supported: 1).`;
    throw unsupportedInventory('UNSUPPORTED_INVENTORY_VERSION', reason, { type: 'version', version });
  }
  const [collection] = Object.values(sources ?? {}).flatMap(unknownCollections);
  if (collection !== undefined) {
    const reason = `Installation inventory contains unsupported resource collection '${collection}'.`;
    throw unsupportedInventory('UNSUPPORTED_RESOURCE_KIND', reason, { type: 'collection', collection });
  }
}

export function toInventoryItems(entries) {
  return entries
    .filter((entry) => entry.isDirectory)
    .map(({ name }) => name)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
