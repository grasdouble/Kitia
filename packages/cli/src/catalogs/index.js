import { discoverCatalogResources } from '@grasdouble/kitia-application/catalogs';

export function runCatalogListCommand(query, ports) {
  return discoverCatalogResources(query, ports);
}
