const kinds = new Set(['skill', 'agent', 'instruction']);
const mappingId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function catalogRepositoryId(repository) {
  let url;
  try {
    url = new URL(repository);
  } catch {
    throw new Error('Catalog repository must be an HTTPS GitHub URL');
  }
  const id = url.pathname
    .slice(1)
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  if (!isGitHubRepositoryUrl(url) || !/^[\w.-]+\/[\w.-]+$/.test(id)) {
    throw new Error('Catalog repository must be an HTTPS GitHub URL');
  }
  return id;
}

function isGitHubRepositoryUrl(url) {
  return url.origin === 'https://github.com' && !url.username && !url.password && !url.search && !url.hash;
}

function unsafeSegment(part) {
  return part === '' || part === '.' || part === '..';
}

function checkedMappingId(id) {
  if (typeof id !== 'string' || id.length > 64 || !mappingId.test(id)) {
    throw new Error('Invalid catalog mapping identifier');
  }
  return id;
}

function checkedMapping(mapping) {
  if (!kinds.has(mapping?.kind) || typeof mapping.path !== 'string') throw new Error('Invalid catalog mapping');
  if (Object.keys(mapping).some((key) => key !== 'kind' && key !== 'id' && key !== 'path')) {
    throw new Error('Invalid catalog mapping fields');
  }
  const path = mapping.path.replace(/\/+$/, '');
  if (/[\\:\p{Cc}]/u.test(path) || path.split('/').some(unsafeSegment)) throw new Error('Unsafe catalog mapping path');
  const { kind, id } = mapping;
  return id === undefined ? { kind, path } : { kind, path, id: checkedMappingId(id) };
}

function mappingList(mode, entries) {
  if (mode === 'basic' && (entries === undefined || (Array.isArray(entries) && entries.length === 0))) return [];
  if (mode !== 'custom' || !Array.isArray(entries)) throw new Error('Catalog mode requires valid custom entries');
  const seen = new Set();
  return entries.map((entry) => {
    const mapping = checkedMapping(entry);
    const keys = [`${mapping.kind}:path:${mapping.path}`];
    if (mapping.id !== undefined) keys.push(`${mapping.kind}:id:${mapping.id}`);
    if (keys.some((key) => seen.has(key))) throw new Error('Duplicate catalog mapping');
    for (const key of keys) seen.add(key);
    return mapping;
  });
}

function catalogName(name) {
  if (typeof name !== 'string') throw new Error('Invalid catalog name');
  const normalized = name.trim();
  if (!normalized || /[/\\:\p{Cc}]/u.test(normalized) || normalized.toUpperCase() === 'CATALOGSOURCES') {
    throw new Error('Invalid catalog name');
  }
  return normalized;
}

const sourceFields = new Set(['name', 'repository', 'mode', 'entries']);

export function registryCatalog(input) {
  if (input === null || typeof input !== 'object' || Object.keys(input).some((key) => !sourceFields.has(key))) {
    throw new Error('Invalid catalog definition fields');
  }
  const { name, repository, mode = 'basic', entries } = input;
  catalogRepositoryId(repository);
  return { name: catalogName(name), repository, mode, entries: mappingList(mode, entries) };
}

export function readRegistryDocument(value) {
  if (value?.catalog_version !== 1 || !Array.isArray(value.sources)) {
    throw new Error('Catalog configuration must have catalog_version 1 and a sources array');
  }
  const names = new Set();
  const repositories = new Set();
  return value.sources.map((input) => {
    const source = registryCatalog(input);
    const name = source.name.toUpperCase();
    // Registrations are compared without case. Earlier versions did compare it, so what they saved still reads.
    const repository = catalogRepositoryId(source.repository);
    if (names.has(name) || repositories.has(repository)) throw new Error(`Duplicate catalog: ${source.name}`);
    names.add(name);
    repositories.add(repository);
    return source;
  });
}

/** Checks a registry before it replaces the saved one: what it adds must not repeat a repository, whatever its case. */
export function checkRegistryChange(value, { sources: saved = [] }) {
  const key = ({ repository }) => catalogRepositoryId(repository).toUpperCase();
  const isSaved = (source) =>
    saved.some(({ name, repository }) => name === source.name && repository === source.repository);
  const sources = readRegistryDocument(value);
  for (const source of sources.filter((item) => !isSaved(item)))
    if (sources.some((other) => other !== source && key(other) === key(source)))
      throw new Error(`Duplicate catalog: ${source.name}`);
}
