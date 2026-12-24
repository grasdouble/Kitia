import { catalogRepositoryId } from './registry.js';

export { CATALOG_PRESETS } from './presets.js';
export { catalogRepositoryId, readRegistryDocument, registryCatalog } from './registry.js';

// The entries of a definition. Forms give them as mappings, the paths of each kind, where a blank one maps nothing.
export function catalogEntries({ entries, mappings = {} }) {
  return (
    entries ??
    Object.entries(mappings).flatMap(([kind, paths]) =>
      [paths]
        .flat()
        .filter((path) => path !== '')
        .map((path) => ({ kind, path })),
    )
  );
}

// A definition as the registry stores it.
export function catalogSource({ name, url, setup = 'basic', entries, mappings }) {
  return { name, repository: url, mode: setup, entries: catalogEntries({ entries, mappings }) };
}

// What an edit saves. The mappings of a form replace the entries of the catalog; an unchanged path keeps its entry,
// and so its identifier. A basic catalog has none.
export function catalogChanges({ setup, entries = [] } = {}, { mappings, ...changes }) {
  if ((changes.setup ?? setup) === 'basic') return { ...changes, entries: [] };
  if (!mappings) return changes;
  const kept = (entry) => entries.find(({ kind, path }) => kind === entry.kind && path === entry.path) ?? entry;
  return { ...changes, entries: catalogEntries({ mappings }).map(kept) };
}

const nameKey = (name) => String(name).trim().toLocaleUpperCase();

function repositoryKey(url) {
  const address = URL.canParse(url) ? new URL(url).href : String(url);
  return address
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .toLocaleLowerCase();
}

function namesake(definitions, { id, name }) {
  return definitions.find((other) => other.id === id || nameKey(other.name) === nameKey(name));
}

function repositoryOwner(definitions, { url }) {
  return definitions.find((other) => repositoryKey(other.url) === repositoryKey(url));
}

// Why the registered catalogs keep a definition from being registered as well, if they do.
export function catalogConflictReason(definitions, definition) {
  if (namesake(definitions, definition)) return 'Catalog name already exists.';
  if (!repositoryOwner(definitions, definition)) return null;
  return `Repository already registered as another catalog (${catalogRepositoryId(definition.url)}).`;
}

export function assertCatalogAvailable(definitions, definition) {
  if (namesake(definitions, definition)) throw new Error(`Catalog already exists: ${definition.name}`);
  if (repositoryOwner(definitions, definition)) {
    throw new Error(`Catalog repository is already registered: ${catalogRepositoryId(definition.url)}`);
  }
}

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
  assertCatalogAvailable(definitions, definition);
  return [...definitions, { ...definition }];
}

export function editCatalog(definitions, id, changes) {
  const current = definitions.find((definition) => definition.id === id);
  if (!current) throw new Error(`Unknown catalog: ${id}`);
  const edited = { ...current, ...changes };
  assertCatalogAvailable(
    definitions.filter((definition) => definition !== current),
    edited,
  );
  return definitions.map((definition) => (definition === current ? edited : definition));
}

export function removeCatalog(definitions, id) {
  if (!definitions.some((definition) => definition.id === id)) throw new Error(`Unknown catalog: ${id}`);
  return definitions.filter((definition) => definition.id !== id);
}
