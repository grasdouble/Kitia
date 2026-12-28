// The notices of an inventory that could not be read, with the code, the file and the advice. No rendering here.

const lockFile = '.agents/kitia-lock.json';
const catalogCodes = new Set(['UNSUPPORTED_CATALOG_VERSION', 'UNSUPPORTED_RESOURCE_KIND', 'INVALID_ARGUMENT']);

const lockIssues = {
  unreadable: ({ reason }) => `Cannot read ${lockFile}: ${reason}`,
  invalid: () => `Invalid installation state in ${lockFile}; restore it from version control before continuing.`,
  version: ({ version }) =>
    `Installation inventory version ${version} is not supported by this CLI (supported: 1). Use a compatible CLI version; do not rewrite or delete the data to change its version.`,
  collection: ({ collection }) =>
    `Source inventory contains unsupported resource collection '${collection}'. Use a compatible CLI version; do not rewrite the inventory.`,
};

export function inventoryFailure({ code = 'CATALOG_ERROR', message, lockIssue }) {
  return { code, message: lockIssue ? lockIssues[lockIssue.type](lockIssue) : message };
}

export function catalogFailure({ catalog, code, missing, message }) {
  const reason = missing ? `Catalog index not found for ${catalog}` : message;
  const shown = catalogCodes.has(code) ? code : 'CATALOG_UNAVAILABLE';
  return `CATALOG · ${shown}: ${catalog} catalog unavailable: ${reason}`;
}
