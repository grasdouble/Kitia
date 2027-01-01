import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { registryDocument } from '@grasdouble/kitia-application/catalog-management';
import { checkRegistryChange, readRegistryDocument } from '@grasdouble/kitia-domain/catalog-management';
import { groupPluginOffers } from '@grasdouble/kitia-domain/catalogs';

import {
  createCatalogIndexReader,
  createCatalogIndexRefresher,
  createCatalogRepositoryReader,
  readCatalogIndex,
} from '../catalogs/index.js';
import { createCatalogManagementAdapter } from './index.js';
import { withRegistryLock, writtenFile } from './registry-file.js';

const registryName = 'catalogSources.json';
const key = (name) => name.toUpperCase();
const canonicalId = (name) => createHash('sha256').update(key(name)).digest('hex');

function privateDefinition({ name, repository, mode, entries }) {
  return { id: canonicalId(name), name, url: repository, setup: mode, entries };
}

function emptyWhenMissing(error, fallback) {
  if (error.code !== 'ENOENT') throw error;
  return fallback;
}

async function readRegistry(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    return emptyWhenMissing(error, { catalog_version: 1, sources: [] });
  }
}

async function writeRegistry(filePath, value) {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const file = await writtenFile(filePath);
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  try {
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

function createRegistryStore(filePath) {
  // Every registry write goes through here: what the reader would reject is never saved.
  async function encode(definitions) {
    const saved = await readRegistry(filePath);
    if (Array.isArray(saved)) return definitions;
    const document = registryDocument(definitions);
    checkRegistryChange(document, saved);
    return document;
  }
  return {
    async read() {
      const persisted = await readRegistry(filePath);
      if (Array.isArray(persisted)) return persisted;
      return readRegistryDocument(persisted).map(privateDefinition);
    },
    async write(definitions) {
      await writeRegistry(filePath, await encode(definitions));
    },
    encode,
    exclusive: (apply) => withRegistryLock(filePath, apply),
  };
}

function listing(path) {
  try {
    return readdirSync(path);
  } catch (error) {
    return emptyWhenMissing(error, []);
  }
}

function legacyIndexes(indexDirectory, name) {
  return listing(indexDirectory)
    .filter((entry) => key(entry) !== key(registryName) && key(entry) === key(`${name}.json`))
    .map((file) => join(indexDirectory, file));
}

function safePackagedId(id) {
  return typeof id === 'string' && /^[\w.-]+$/.test(id) && id !== '.' && id !== '..';
}

function createIndexPaths(indexDirectory) {
  function canonical({ name }) {
    return join(indexDirectory, '.kitia-index', `${canonicalId(name)}.json`);
  }
  function packaged({ id }) {
    return safePackagedId(id) ? join(indexDirectory, `${id}.json`) : null;
  }
  function read(definition) {
    const path = canonical(definition);
    if (existsSync(path)) return path;
    const packagedPath = packaged(definition);
    if (packagedPath && existsSync(packagedPath)) return packagedPath;
    const legacy = legacyIndexes(indexDirectory, definition.name);
    if (legacy.length > 1) throw new Error(`Catalog ${definition.name} has multiple legacy indexes`);
    return legacy[0] ?? path;
  }
  async function remove(definition) {
    const paths = new Set([
      canonical(definition),
      packaged(definition),
      ...legacyIndexes(indexDirectory, definition.name),
    ]);
    for (const path of paths) if (path) await rm(path, { force: true });
  }
  return { canonical, read, remove };
}

// What a workspace holds locally for a catalog: its index files and the clone they are read from.
function createCatalogFiles(repositoryDirectory, paths, refreshIndex) {
  async function release({ id }) {
    if (!safePackagedId(id)) return;
    const clone = join(repositoryDirectory, id);
    // Only a clone is dropped; anything else found there is left for the next indexing to refuse.
    if (existsSync(join(clone, '.git'))) await rm(clone, { recursive: true, force: true });
  }
  async function forget(definition) {
    await release(definition);
    await paths.remove(definition);
  }
  return { index: refreshIndex, release, forget };
}

function unlessMissing(error) {
  if (error.code === 'ENOENT') return undefined;
  throw error;
}

// Cached counts stay known when the repository cannot be checked. The reason of a failed check can quote local
// paths and command lines: a refresh reports it in full.
function createStatusReader(paths, readCatalogRepository) {
  const readIndex = (definition) => readCatalogIndex(paths.read(definition), definition);
  async function cachedResourceCount(definition) {
    try {
      return countIndexedPackages(await readIndex(definition));
    } catch {
      return 0;
    }
  }
  async function readStatus(definition) {
    const index = await readIndex(definition).catch(unlessMissing);
    if (!index) return { unavailable: true, error: 'Not indexed yet. Refresh this catalog.', resourceCount: 0 };
    const resourceCount = countIndexedPackages(index);
    try {
      const head = await readCatalogRepository.head(definition);
      return { freshness: index.source_ref.toLowerCase() === head ? 'current' : 'outdated', resourceCount };
    } catch {
      return { unavailable: true, error: 'The repository could not be checked. Refresh to see why.', resourceCount };
    }
  }
  return { cachedResourceCount, readStatus };
}

function countIndexedPackages(index) {
  const offers = (index.plugins ?? []).map(({ id, sourcePath }) => ({
    id,
    name: id.split('@')[0],
    catalog: index.catalog_name,
    ref: index.source_ref,
    packagePath: sourcePath,
  }));
  return index.resources.length + groupPluginOffers(offers).length;
}

export function createCatalogWorkspace(configDir) {
  const catalogDefinitionsFile = join(configDir, registryName);
  const indexDirectory = join(configDir, 'source-catalogs');
  const storage = createRegistryStore(catalogDefinitionsFile);
  const paths = createIndexPaths(indexDirectory);
  const refreshIndex = createCatalogIndexRefresher({
    indexDirectory,
    indexFileFor: paths.canonical,
    countResources: countIndexedPackages,
  });
  const repositoryDirectory = join(indexDirectory, 'repositories');
  const readCatalogRepository = createCatalogRepositoryReader(repositoryDirectory);
  const { cachedResourceCount, readStatus } = createStatusReader(paths, readCatalogRepository);
  const { catalogDefinitions, catalogIndex: catalogRegistryIndex } = createCatalogManagementAdapter({
    storage,
    refreshIndex,
    readStatus,
  });
  return {
    cachedResourceCount,
    catalogDefinitionsFile,
    catalogIdForName: canonicalId,
    indexDirectory,
    catalogDefinitions,
    catalogRegistryIndex,
    catalogIndex: createCatalogIndexReader({ catalogDefinitions, indexDirectory, indexFileFor: paths.read }),
    indexFileFor: paths.read,
    indexWriteFileFor: paths.canonical,
    encodeDefinitions: storage.encode,
    exclusively: storage.exclusive,
    catalogFiles: createCatalogFiles(repositoryDirectory, paths, refreshIndex),
    readCatalogRepository,
  };
}
