import {
  CATALOG_PRESETS,
  addCatalog as addDefinition,
  editCatalog as editDefinition,
  removeCatalog as removeDefinition,
  searchCatalogs,
  sortCatalogs,
} from '@grasdouble/kitia-domain/catalog-management';

export { CATALOG_PRESETS };
export {
  catalogRepositoryId,
  readRegistryDocument,
  registryCatalog,
} from '@grasdouble/kitia-domain/catalog-management';

async function definitionsFrom(catalogDefinitions) {
  const result = await catalogDefinitions.list();
  return Array.isArray(result) ? { definitions: result, unavailable: [] } : result;
}

export async function listCatalogs({ query = '' } = {}, { catalogDefinitions }) {
  const { definitions, unavailable = [] } = await definitionsFrom(catalogDefinitions);
  return { catalogs: sortCatalogs(searchCatalogs(definitions, query)), unavailable };
}

export async function addCatalog(definition, { catalogDefinitions }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const next = addDefinition(definitions, definition);
  await catalogDefinitions.add(definition);
  return next;
}

export async function editCatalog(id, changes, { catalogDefinitions }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const next = editDefinition(definitions, id, changes);
  await catalogDefinitions.edit(id, changes);
  return next;
}

export async function removeCatalog(id, { catalogDefinitions }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const next = removeDefinition(definitions, id);
  await catalogDefinitions.remove(id);
  return next;
}

export async function refreshCatalog(id, { catalogDefinitions, catalogIndex }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  if (!definitions.some((definition) => definition.id === id)) throw new Error(`Unknown catalog: ${id}`);
  const { added, updated, removed } = await catalogIndex.refresh(id);
  return { catalog: id, added, updated, removed };
}
export async function addCatalogFromPreset(id, { catalogDefinitions, catalogPresets = CATALOG_PRESETS }) {
  const preset = catalogPresets.find((item) => item.id === id);
  if (!preset) throw new Error(`Unknown catalog preset: ${id}`);
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const definition = { ...preset, setup: preset.setup ?? 'basic' };
  const next = addDefinition(definitions, definition);
  await catalogDefinitions.add(definition);
  return next;
}

export async function getCatalogStatuses({ query = '' } = {}, { catalogDefinitions, catalogIndex }) {
  const { definitions, unavailable = [] } = await definitionsFrom(catalogDefinitions);
  const catalogs = sortCatalogs(searchCatalogs(definitions, query));
  const results = await Promise.all(
    catalogs.map(async (catalog) => {
      try {
        return { ...catalog, ...(await catalogIndex.status(catalog.id)) };
      } catch (error) {
        return { ...catalog, unavailable: true, error: error.message };
      }
    }),
  );
  return { catalogs: results, unavailable };
}

export async function exportCatalogConfiguration(_request = {}, { catalogDefinitions }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  return { version: 1, catalogs: definitions };
}

function normalizedRepository(url) {
  return url.trim().replace(/\/+$/, '').toLocaleLowerCase();
}

function findImportConflict(definitions, candidate, name, url) {
  return (
    definitions.find((definition) => definition.id === candidate.id) ??
    definitions.find((definition) => definition.name.trim().toLocaleLowerCase() === name) ??
    definitions.find((definition) => normalizedRepository(definition.url) === url)
  );
}

async function importCandidate(candidate, definitions, catalogDefinitions, configuredNames, configuredUrls) {
  const name = candidate.name.trim().toLocaleLowerCase();
  const url = normalizedRepository(candidate.url);
  const conflict = findImportConflict(definitions, candidate, name, url);
  if (conflict || configuredNames.has(name) || configuredUrls.has(url)) {
    return { catalog: candidate.id, existing: conflict?.id ?? null };
  }
  await catalogDefinitions.add(candidate);
  definitions.push(candidate);
  configuredNames.add(name);
  configuredUrls.add(url);
  return null;
}

export async function importCatalogConfiguration(configuration, { catalogDefinitions }) {
  if (configuration.version !== 1 || !Array.isArray(configuration.catalogs)) {
    throw new Error('Unsupported catalog configuration');
  }
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const imported = [];
  const conflicts = [];
  const configuredNames = new Set(definitions.map(({ name }) => name.trim().toLocaleLowerCase()));
  const configuredUrls = new Set(definitions.map(({ url }) => normalizedRepository(url)));
  for (const candidate of configuration.catalogs) {
    const conflict = await importCandidate(candidate, definitions, catalogDefinitions, configuredNames, configuredUrls);
    if (conflict) conflicts.push(conflict);
    else imported.push(candidate.id);
  }
  return { imported, conflicts };
}

async function refreshOneCatalog(id, catalogIndex) {
  try {
    const result = await catalogIndex.refresh(id);
    return {
      catalog: id,
      added: result.added ?? 0,
      updated: result.updated ?? 0,
      removed: result.removed ?? 0,
    };
  } catch (error) {
    return { catalog: id, error: error.message };
  }
}

function addRefreshResult(result, counts, errors, results) {
  if ('error' in result) {
    counts.failed += 1;
    errors.push({ catalog: result.catalog, message: result.error });
    return;
  }
  results.push(result);
  counts.succeeded += 1;
  counts.added += result.added;
  counts.updated += result.updated;
  counts.removed += result.removed;
}

export async function refreshAllCatalogs(_request = {}, { catalogDefinitions, catalogIndex }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const errors = [];
  const results = [];
  const counts = { succeeded: 0, failed: 0, added: 0, updated: 0, removed: 0 };
  for (const { id } of definitions) {
    addRefreshResult(await refreshOneCatalog(id, catalogIndex), counts, errors, results);
  }
  return { counts, errors, results };
}
