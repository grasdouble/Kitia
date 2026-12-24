import {
  CATALOG_PRESETS,
  addCatalog as addDefinition,
  assertCatalogAvailable,
  catalogChanges,
  catalogConflictReason,
  catalogSource,
  editCatalog as editDefinition,
  registryCatalog,
  removeCatalog as removeDefinition,
  searchCatalogs,
  sortCatalogs,
} from '@grasdouble/kitia-domain/catalog-management';

export { CATALOG_PRESETS };
export { catalogRepositoryId, readRegistryDocument } from '@grasdouble/kitia-domain/catalog-management';

// The version-1 registry format, which is also what catalog configurations are exchanged in.
export function registryDocument(definitions) {
  return { catalog_version: 1, sources: definitions.map(catalogSource) };
}

// A definition as the workspace keeps it, from a registry source. Refuses what the registry would not read back.
export function catalogDefinition(source, catalogIdForName) {
  const { name, repository: url, mode: setup, entries } = registryCatalog(source);
  return { id: catalogIdForName(name), name, url, setup, entries };
}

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
  const applied = catalogChanges(
    definitions.find((definition) => definition.id === id),
    changes,
  );
  const next = editDefinition(definitions, id, applied);
  await catalogDefinitions.edit(id, applied);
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
  const result = await catalogIndex.refresh(id);
  const { added, updated, removed } = result;
  return { catalog: id, added, updated, removed, ...indexedCount(result) };
}

// An index that reports how many resources it now holds says so to the caller.
function indexedCount({ resources }) {
  return resources === undefined ? {} : { resources };
}
function presetDefinition(id, presets = CATALOG_PRESETS) {
  const preset = presets.find((item) => item.id === id);
  if (!preset) throw new Error(`Unknown catalog preset: ${id}`);
  // A preset is saved under its catalog name, which can differ from the name it is offered under.
  const { catalogName = preset.name, ...definition } = preset;
  return { ...definition, name: catalogName, setup: preset.setup ?? 'basic' };
}

export async function addCatalogFromPreset(id, { catalogDefinitions, catalogPresets }) {
  const definition = presetDefinition(id, catalogPresets);
  const { definitions } = await definitionsFrom(catalogDefinitions);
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
  return registryDocument(definitions);
}

export async function importCatalogConfiguration(document, { catalogDefinitions, catalogIdForName }) {
  if (document?.catalog_version !== 1 || !Array.isArray(document.sources)) {
    throw new Error('Unsupported catalog configuration');
  }
  // The whole file is checked before the first catalog is saved.
  const candidates = document.sources.map((source) => catalogDefinition(source, catalogIdForName));
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const registered = [...definitions];
  const added = [];
  const ignored = [];
  for (const candidate of candidates) {
    const reason = catalogConflictReason(registered, candidate);
    if (reason) {
      ignored.push({ name: candidate.name, reason });
      continue;
    }
    await catalogDefinitions.add(candidate);
    registered.push(candidate);
    added.push(candidate);
  }
  return { added, ignored };
}

async function refreshOneCatalog(id, catalogIndex) {
  try {
    const result = await catalogIndex.refresh(id);
    return {
      catalog: id,
      added: result.added ?? 0,
      updated: result.updated ?? 0,
      removed: result.removed ?? 0,
      ...indexedCount(result),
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

// The changes below keep each catalog's local files in step with its definition. `catalogFiles` is what the
// workspace knows of them: `index` reads a repository into the catalog's index, `release` drops the clone kept for a
// catalog, and `forget` drops its clone and its index.
export async function addIndexedCatalog(definition, { catalogDefinitions, catalogFiles, catalogIdForName }) {
  const added = catalogDefinition(catalogSource(definition), catalogIdForName);
  const { definitions } = await definitionsFrom(catalogDefinitions);
  assertCatalogAvailable(definitions, added);
  // A clone left under this name may be of another repository.
  await catalogFiles.release(added);
  // Indexed before it is saved: a repository that cannot be read leaves the registry as it was.
  const { resources } = await catalogFiles.index(added);
  await catalogDefinitions.add(added);
  return { catalog: added.name, resources };
}

export function addIndexedPreset(id, dependencies) {
  return addIndexedCatalog(presetDefinition(id, dependencies.catalogPresets), dependencies);
}

function registeredCatalog(definitions, id) {
  const definition = definitions.find((item) => item.id === id);
  if (!definition) throw new Error(`Unknown catalog: ${id}`);
  return definition;
}

export async function editIndexedCatalog(id, changes, { catalogDefinitions, catalogFiles, catalogIdForName }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const current = registeredCatalog(definitions, id);
  const applied = catalogChanges(current, changes);
  const edited = catalogDefinition(catalogSource({ ...current, ...applied }), catalogIdForName);
  assertCatalogAvailable(
    definitions.filter((definition) => definition !== current),
    edited,
  );
  const renamed = edited.id !== current.id;
  // A clone only serves the repository it was made from.
  if (renamed || edited.url !== current.url) await catalogFiles.release(edited);
  const { resources } = await catalogFiles.index(edited);
  await catalogDefinitions.edit(id, applied);
  if (renamed) await catalogFiles.forget(current);
  return { catalog: edited.name, resources };
}

export async function removeIndexedCatalog(id, { catalogDefinitions, catalogFiles }) {
  const { definitions } = await definitionsFrom(catalogDefinitions);
  const removed = registeredCatalog(definitions, id);
  await catalogDefinitions.remove(id);
  await catalogFiles.forget(removed);
  return { catalog: removed.name };
}

// A saved catalog stays saved when its index cannot be read: a later refresh retries it.
async function indexImported(definition, catalogFiles, refreshed, refreshFailures) {
  try {
    await catalogFiles.release(definition);
    const { resources } = await catalogFiles.index(definition);
    refreshed.push({ name: definition.name, count: resources });
  } catch (error) {
    refreshFailures.push({ name: definition.name, message: error.message });
  }
}

export async function importIndexedCatalogs(document, dependencies) {
  const { added, ignored } = await importCatalogConfiguration(document, dependencies);
  const refreshed = [];
  const refreshFailures = [];
  for (const definition of added) {
    await indexImported(definition, dependencies.catalogFiles, refreshed, refreshFailures);
  }
  return { added: added.map(({ name }) => name), ignored, refreshed, refreshFailures };
}
