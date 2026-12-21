import { loadCatalogMarketplaces, loadCatalogPlugins } from '../core/catalogs/indexes.js';
import type { CatalogPlugin } from '../core/plugins/model.js';
import { CatalogError } from '../core/resources/model.js';

export const readCatalogMarketplaces = loadCatalogMarketplaces;

export function readCatalogPlugins(names?: string[]): CatalogPlugin[] {
  return loadCatalogPlugins(names);
}

export function requireCurrentCatalogPlugin(plugin: CatalogPlugin): CatalogPlugin {
  const current = loadCatalogPlugins([plugin.catalog], false).find(
    (entry) => entry.client === plugin.client && entry.id === plugin.id && entry.marketplace === plugin.marketplace,
  );
  if (!current || current.repository !== plugin.repository || current.ref !== plugin.ref) {
    throw new CatalogError(
      'The catalog plugin changed or is no longer available. Review it again.',
      'INVALID_ARGUMENT',
    );
  }
  return current;
}
