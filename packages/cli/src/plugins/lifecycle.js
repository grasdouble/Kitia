import {
  installCatalogPlugins,
  removeCatalogPlugins,
  updateCatalogPlugins,
} from '@grasdouble/kitia-application/plugins';

const operations = {
  install: installCatalogPlugins,
  update: updateCatalogPlugins,
  remove: removeCatalogPlugins,
};

export async function runNativePluginLifecycleCommand({ operation, selections }, { marketplaceClients, confirm }) {
  const apply = operations[operation];
  if (!apply) throw new Error(`Unsupported native plugin operation: ${operation}`);
  if (!(await confirm({ operation, selections }))) return { cancelled: true };
  return apply(selections, { marketplaceClients, consent: true, confirm });
}
