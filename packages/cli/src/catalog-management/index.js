import {
  addCatalog,
  addCatalogFromPreset,
  editCatalog,
  exportCatalogConfiguration,
  getCatalogStatuses,
  importCatalogConfiguration,
  listCatalogs,
  refreshAllCatalogs,
  refreshCatalog,
  removeCatalog,
} from '@grasdouble/kitia-application/catalog-management';

export const listConfiguredCatalogs = listCatalogs;
export const addConfiguredCatalog = addCatalog;
export const addConfiguredCatalogFromPreset = addCatalogFromPreset;
export const editConfiguredCatalog = editCatalog;
export const removeConfiguredCatalog = removeCatalog;
export const refreshConfiguredCatalog = refreshCatalog;
export const refreshAllConfiguredCatalogs = refreshAllCatalogs;
export const getConfiguredCatalogStatuses = getCatalogStatuses;
export const exportConfiguredCatalogs = exportCatalogConfiguration;
export const importConfiguredCatalogs = importCatalogConfiguration;
