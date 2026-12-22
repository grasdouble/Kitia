export { CATALOG_PRESETS } from './presets.js';
export { catalogRepositoryId, readRegistryDocument, registryCatalog } from './registry.js';

const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

export function searchCatalogs(definitions, query = '') {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [...definitions];
  return definitions.filter(({ id, name, url }) => `${id} ${name} ${url}`.toLocaleLowerCase().includes(normalized));
}

export function sortCatalogs(definitions) {
  return [...definitions].sort(
    (left, right) =>
      compareText(left.name.toLocaleLowerCase(), right.name.toLocaleLowerCase()) || compareText(left.id, right.id),
  );
}

export function addCatalog(definitions, definition) {
  if (definitions.some(({ id }) => id === definition.id)) throw new Error(`Catalog already exists: ${definition.id}`);
  return [...definitions, { ...definition }];
}

export function editCatalog(definitions, id, changes) {
  if (!definitions.some((definition) => definition.id === id)) throw new Error(`Unknown catalog: ${id}`);
  if (
    changes.id !== undefined &&
    changes.id !== id &&
    definitions.some(({ id: existing }) => existing === changes.id)
  ) {
    throw new Error(`Catalog already exists: ${changes.id}`);
  }
  return definitions.map((definition) => (definition.id === id ? { ...definition, ...changes } : definition));
}

export function removeCatalog(definitions, id) {
  if (!definitions.some((definition) => definition.id === id)) throw new Error(`Unknown catalog: ${id}`);
  return definitions.filter((definition) => definition.id !== id);
}
