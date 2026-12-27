import { unavailableCatalogCode } from '@grasdouble/kitia-domain/catalogs';

export const standaloneKinds = new Set(['skill', 'agent', 'instruction']);

const catalogKey = (name) => name.toUpperCase();
export const failure = (message, code) => Object.assign(new Error(message), { code });

export function unavailableCatalog(catalog, error) {
  return failure(`Catalog ${catalog} is unavailable: ${error.message}`, unavailableCatalogCode(error));
}

function matchesIdentity(resource, { kind, id, catalog }) {
  if (kind ? resource.kind !== kind : !standaloneKinds.has(resource.kind)) return false;
  if (resource.id !== id && resource.name !== id) return false;
  return !catalog || catalogKey(catalog) === catalogKey(resource.catalog);
}

function matches(resource, query) {
  const { client, path } = query;
  return (
    matchesIdentity(resource, query) &&
    (!client || resource.client === client) &&
    (!path || resource.packagePath === path)
  );
}

export async function findCatalogResource(catalogIndex, query) {
  const snapshot = await catalogIndex.read(query.catalog);
  const { id, catalog } = query;
  const unavailable =
    catalog && snapshot.unavailable.find((entry) => catalogKey(entry.catalog) === catalogKey(catalog));
  if (unavailable) throw unavailableCatalog(catalog, unavailable.error);
  const candidates = snapshot.resources.filter((resource) => matches(resource, query));
  if (candidates.length === 0) throw failure(`Resource not found: ${id}`, 'RESOURCE_NOT_FOUND');
  if (candidates.length !== 1)
    throw failure(`Ambiguous resource: ${id}; specify its kind and catalog`, 'AMBIGUOUS_RESOURCE');
  return candidates[0];
}
