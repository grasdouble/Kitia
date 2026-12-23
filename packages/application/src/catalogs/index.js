import { filterCatalogResources } from '@grasdouble/kitia-domain/catalogs';

export { groupPluginOffers } from '@grasdouble/kitia-domain/catalogs';
export { assessCatalogSnapshot, catalogUpdateStatus, matchInstalledResource } from './installation-status.js';

export async function discoverCatalogResources(query, { catalogIndex }) {
  const snapshot = await catalogIndex.read();
  return {
    resources: filterCatalogResources(snapshot.resources, query),
    unavailable: snapshot.unavailable,
    empty: snapshot.empty,
  };
}

export async function inspectCatalogResource(resource, { ref = resource.ref, resourceSource }) {
  const inspection = await resourceSource.inspect(resource, ref);
  return { resource, ref, ...inspection };
}

export async function listCatalogResourceRevisions(resource, { resourceHistory }) {
  return resourceHistory.list(resource, 256);
}
