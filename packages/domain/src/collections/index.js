const KINDS = new Set(['skill', 'agent', 'instruction']);
const SHA = /^[a-f\d]{40}$/i;
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value;
}
function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid ${label}`);
  return value;
}
function relativePath(value, label) {
  text(value, label);
  if (
    value.includes('\\') ||
    value.includes('\0') ||
    value.startsWith('/') ||
    value.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error(`Invalid ${label}`);
  return value;
}
function parseRepositoryUrl(value) {
  try {
    return new URL(value);
  } catch {
    throw new Error('Invalid collection repository URL');
  }
}
function repositoryPath(url) {
  return url.pathname
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')
    .slice(1);
}
function isValidRepositoryUrl(url, path) {
  return (
    url.protocol === 'https:' &&
    url.hostname.toLowerCase() === 'github.com' &&
    !url.username &&
    !url.password &&
    !url.port &&
    !url.search &&
    !url.hash &&
    REPOSITORY.test(path)
  );
}
function repositoryId(value) {
  const url = parseRepositoryUrl(value);
  const path = repositoryPath(url);
  if (!isValidRepositoryUrl(url, path)) throw new Error('Invalid collection repository URL');
  return path.toLowerCase();
}
function validateEntry(raw) {
  const entry = record(raw, 'catalog entry');
  if (Object.keys(entry).some((key) => !['kind', 'id', 'path'].includes(key)) || !KINDS.has(entry.kind))
    throw new Error('Invalid catalog entry');
  const path = relativePath(text(entry.path, 'catalog entry path').replace(/\/+$/, ''), 'catalog entry path');
  validateOptionalEntryId(entry.id);
  return { kind: entry.kind, ...(entry.id === undefined ? {} : { id: entry.id }), path };
}
function validateOptionalEntryId(id) {
  if (id !== undefined && (typeof id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 64))
    throw new Error('Invalid catalog entry id');
}
function validateEntries(value) {
  if (!Array.isArray(value)) throw new Error('Custom catalog entries must be an array');
  const identities = new Set();
  return value.map((raw) => {
    const entry = validateEntry(raw);
    const key = `${entry.kind}\0${entry.id ?? entry.path}`;
    if (identities.has(key)) throw new Error('Duplicate catalog entry');
    identities.add(key);
    return entry;
  });
}
function validateResource(raw) {
  const item = record(raw, 'resource reference');
  validateResourceFields(item);
  validateResourceIdentity(item);
  validateResourceMetadata(item);
  return item;
}
function validateResourceFields(item) {
  if (
    Object.keys(item).some(
      (key) => !['kind', 'id', 'source_path', 'description', 'license_status', 'apply_to'].includes(key),
    )
  )
    throw new Error('Unexpected resource field');
  if (!KINDS.has(item.kind)) throw new Error(`Unsupported resource kind: ${item.kind}`);
}
function validateResourceIdentity(item) {
  const id = text(item.id, 'resource id');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 64) throw new Error('Invalid resource id');
  validateResourcePath(item.kind, id, relativePath(item.source_path, 'resource source_path'));
}
function validateResourcePath(kind, id, path) {
  if (kind === 'skill') {
    if (path.split('/').at(-1) !== id) throw new Error('Skill source_path must end with its id');
    return;
  }
  const basename = path
    .split('/')
    .at(-1)
    .replace(kind === 'agent' ? /(?:\.agent)?\.md$/i : /(?:\.instructions)?\.md$/i, '');
  if (
    basename
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') !== id
  )
    throw new Error(`source_path must identify ${kind} ${id}`);
}
function validateResourceMetadata(item) {
  text(item.description, 'resource description');
  text(item.license_status, 'resource license_status');
  if (
    item.apply_to !== undefined &&
    (!Array.isArray(item.apply_to) || item.apply_to.some((value) => typeof value !== 'string'))
  )
    throw new Error('Invalid apply_to');
  if (item.kind !== 'instruction' && item.apply_to !== undefined)
    throw new Error('apply_to is supported only for instructions');
}

function validateCollectionHeader(value) {
  if (
    value.collection_version !== 1 ||
    !Array.isArray(value.catalogs) ||
    value.catalogs.length === 0 ||
    Object.keys(value).some((key) => !['collection_version', 'catalogs', 'signature'].includes(key))
  )
    throw new Error('Resource collection must have collection_version: 1 and a non-empty catalogs array');
}
function validateCatalogs(catalogs) {
  const names = new Set();
  const repositories = new Set();
  for (const raw of catalogs) validateCatalog(raw, names, repositories);
}
function validateCatalog(raw, names, repositories) {
  const item = record(raw, 'catalog');
  validateCatalogFields(item);
  const name = text(item.name, 'catalog name');
  if (name !== name.trim() || /[\\/:\0-\x1f\x7f-\x9f]/u.test(name)) throw new Error('Invalid catalog name');
  validateCatalogUniqueness(name, repositoryId(item.repository), names, repositories);
  validateCatalogContents(item);
}
function validateCatalogFields(item) {
  if (
    Object.keys(item).some((key) => !['name', 'repository', 'mode', 'entries', 'source_ref', 'resources'].includes(key))
  )
    throw new Error('Unexpected catalog field');
}
function validateCatalogUniqueness(name, repository, names, repositories) {
  const nameKey = name.toLocaleUpperCase();
  if (names.has(nameKey) || repositories.has(repository)) throw new Error('Duplicate catalog name or repository');
  names.add(nameKey);
  repositories.add(repository);
}
function validateCatalogContents(item) {
  validateCatalogMode(item.mode);
  validateCatalogEntries(item.mode, item.entries);
  validateCatalogSourceRef(item.source_ref);
  validateResourceReferences(item.resources);
}
function validateCatalogMode(mode) {
  if (mode !== undefined && !['basic', 'custom'].includes(mode)) throw new Error('Invalid catalog mode');
}
function validateCatalogEntries(mode, entries) {
  if (mode === 'custom') {
    validateEntries(entries);
    return;
  }
  if (entries !== undefined && validateEntries(entries).length > 0)
    throw new Error('Basic catalogs cannot contain entries');
}
function validateCatalogSourceRef(sourceRef) {
  if (!SHA.test(sourceRef ?? '')) throw new Error('Invalid catalog source_ref: expected a full commit SHA');
}
function validateResourceReferences(resources) {
  if (!Array.isArray(resources) || resources.length === 0)
    throw new Error('Catalog resources must be a non-empty array');
  const identities = new Set();
  for (const rawResource of resources) {
    const resource = validateResource(rawResource);
    const key = `${resource.kind}\0${resource.id}`;
    if (identities.has(key)) throw new Error('Duplicate resource reference');
    identities.add(key);
  }
}
function validateSignature(signature) {
  const sig = record(signature, 'signature');
  if (
    Object.keys(sig).some((key) => !['signature_version', 'algorithm', 'key_id', 'value'].includes(key)) ||
    sig.signature_version !== 1 ||
    sig.algorithm !== 'Ed25519' ||
    !/^sha256:[a-f\d]{64}$/.test(sig.key_id ?? '') ||
    typeof sig.value !== 'string'
  )
    throw new Error('Invalid collection signature envelope');
  if (!/^[A-Za-z0-9+/]{85}[AQgw]==$/.test(sig.value)) throw new Error('Invalid collection signature value');
}
export function validateCollection(input) {
  const value = record(input, 'collection');
  validateCollectionHeader(value);
  validateCatalogs(value.catalogs);
  if (value.signature !== undefined) validateSignature(value.signature);
  return value;
}

function sortJson(value) {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortJson(value[key])]),
    );
  return value;
}
export function canonicalizeCollection(value) {
  return JSON.stringify(sortJson(value));
}
