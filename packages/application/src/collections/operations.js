import { catalogEntries } from '@grasdouble/kitia-domain/catalog-management';
import { canonicalizeCollection, validateCollection } from '@grasdouble/kitia-domain/collections';

function repositoryName(value) {
  return new URL(value).pathname
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .slice(1);
}

const normalizedRepository = (value) => repositoryName(value).toLocaleLowerCase();

function resourceReference(resource) {
  return {
    kind: resource.kind,
    id: resource.id,
    source_path: resource.source_path,
    description: resource.description,
    license_status: resource.license_status,
    ...(resource.kind === 'instruction' && (resource.apply_to ?? resource.applyTo) !== undefined
      ? { apply_to: resource.apply_to ?? resource.applyTo }
      : {}),
  };
}

function catalogIdFromName(name) {
  return (
    name
      .trim()
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'catalog'
  );
}

function parseSelector(selector) {
  const [catalogId, kind, ...parts] = String(selector).split(':');
  const id = parts.join(':');
  if (!catalogId || !kind || !id) throw new Error(`Invalid resource selector: ${selector}`);
  return { catalogId, kind, id };
}

async function getExportGroup(catalogId, definitions, catalogIndex, groups) {
  const definition = definitions.find((item) => item.id === catalogId);
  if (!definition) throw new Error(`Unknown catalog: ${catalogId}`);
  let group = groups.get(catalogId);
  if (group) return group;
  const index = await catalogIndex.read(catalogId);
  if (!/^[a-f\d]{40}$/i.test(index?.source_ref ?? ''))
    throw new Error(`Resource catalog has no full commit pin: ${catalogId}`);
  group = { definition, index, resources: [] };
  groups.set(catalogId, group);
  return group;
}

async function collectExportResources(selectors, definitions, catalogIndex) {
  const groups = new Map();
  for (const selector of selectors) {
    const { catalogId, kind, id } = parseSelector(selector);
    const group = await getExportGroup(catalogId, definitions, catalogIndex, groups);
    const resource = group.index.resources.find((item) => item.kind === kind && item.id === id);
    if (!resource) throw new Error(`Collection resource is not available: ${selector}`);
    group.resources.push(resourceReference(resource));
  }
  return groups;
}

function exportCatalog({ definition, index, resources }) {
  const mode = definition.setup ?? 'basic';
  return {
    name: definition.name,
    repository: definition.url,
    mode,
    ...(mode === 'custom' ? { entries: catalogEntries(definition) } : {}),
    source_ref: index.source_ref.toLowerCase(),
    resources,
  };
}

async function signManifest(manifest, signingKey, signature) {
  if (!signingKey) return manifest;
  if (!signature?.sign) throw new Error('Signing is unavailable');
  return { ...manifest, signature: await signature.sign(canonicalizeCollection(manifest), signingKey) };
}

export async function exportCollection(
  { selectors, signingKey } = {},
  { catalogDefinitions, catalogIndex, signature },
) {
  if (!Array.isArray(selectors) || selectors.length === 0)
    throw new Error('A resource collection must select at least one resource');
  const definitions = await catalogDefinitions.list();
  const groups = await collectExportResources(selectors, definitions, catalogIndex);
  const manifest = validateCollection({
    collection_version: 1,
    catalogs: [...groups.values()].map(exportCatalog),
  });
  return signManifest(manifest, signingKey, signature);
}

async function verifyManifestSignature(manifest, signature, trustedKey) {
  if (trustedKey && !manifest.signature)
    throw new Error('A trusted collection key was provided, but the collection is unsigned');
  if (!manifest.signature) return;
  if (!trustedKey) throw new Error('Signed collection requires a public key explicitly approved out of band');
  if (!signature?.verify || manifest.signature.algorithm !== 'Ed25519')
    throw new Error('Unsupported or unavailable collection signature');
  const unsigned = { ...manifest };
  delete unsigned.signature;
  if (!(await signature.verify(canonicalizeCollection(unsigned), manifest.signature, trustedKey)))
    throw new Error(`Collection signature verification failed for ${manifest.signature.key_id}`);
}

function importedCatalogDefinition(catalog, id) {
  const custom = catalog.mode === 'custom';
  return {
    id,
    name: catalog.name,
    url: catalog.repository,
    setup: catalog.mode ?? 'basic',
    ...(custom ? { entries: catalog.entries } : {}),
    ...(custom ? { mappings: Object.fromEntries((catalog.entries ?? []).map(({ kind, path }) => [kind, path])) } : {}),
  };
}

function importedResource(resource) {
  return {
    kind: resource.kind,
    id: resource.id,
    source_path: resource.source_path,
    description: resource.description,
    license_status: resource.license_status,
    ...(resource.apply_to === undefined ? {} : { apply_to: resource.apply_to }),
  };
}

function importedCatalogIndex(catalog, repositoryId) {
  return {
    catalog_version: 1,
    catalog_name: catalog.name,
    source_repository: repositoryId,
    source_ref: catalog.source_ref.toLowerCase(),
    resources: catalog.resources.map(importedResource),
  };
}

function findExistingCatalog(catalog, definitions, repositoryId) {
  return definitions.find(
    ({ name, url }) =>
      name.toLocaleUpperCase() === catalog.name.toLocaleUpperCase() || normalizedRepository(url) === repositoryId,
  );
}

// The index of a collection only holds what it references, so it never replaces the one of a configured catalog.
function planCatalogImport(catalog, definitions, additions) {
  const repositoryId = normalizedRepository(catalog.repository);
  if (findExistingCatalog(catalog, definitions, repositoryId))
    throw new Error(
      `Cannot import collection: catalog name or repository is already configured (${catalog.name}). Nothing was changed.`,
    );
  const id = catalogIdFromName(catalog.name);
  if (definitions.some((item) => item.id === id)) throw new Error(`Catalog identifier conflict: ${catalog.name}`);
  additions.push(importedCatalogDefinition(catalog, id));
  return { id, index: importedCatalogIndex(catalog, repositoryName(catalog.repository)) };
}

function createImportPlan(catalogs, definitions) {
  const additions = [];
  const indexes = catalogs.map((catalog) => planCatalogImport(catalog, definitions, additions));
  return { additions, indexes };
}

export async function importCollection(input, { catalogDefinitions, collectionPublisher, signature, trustedKey } = {}) {
  const manifest = validateCollection(input);
  await verifyManifestSignature(manifest, signature, trustedKey);
  const definitions = await catalogDefinitions.list();
  const { additions, indexes } = createImportPlan(manifest.catalogs, definitions);
  if (!collectionPublisher?.publish) throw new Error('Collection publisher is unavailable');
  await collectionPublisher.publish({ definitions: additions, indexes });
  return {
    imported: manifest.catalogs.map(({ name }) => name),
    resources: manifest.catalogs.reduce((sum, { resources }) => sum + resources.length, 0),
  };
}
