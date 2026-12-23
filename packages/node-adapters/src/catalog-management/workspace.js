import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { readRegistryDocument } from '@grasdouble/kitia-application/catalog-management';
import { groupPluginOffers } from '@grasdouble/kitia-application/catalogs';

import {
  createCatalogIndexReader,
  createCatalogIndexRefresher,
  createCatalogRepositoryReader,
  readCatalogIndex,
} from '../catalogs/index.js';
import { createCatalogManagementAdapter } from './index.js';

const registryName = 'catalogSources.json';
const key = (name) => name.toUpperCase();
const canonicalId = (name) => createHash('sha256').update(key(name)).digest('hex');

function persistedCatalog({ name, url, setup = 'basic', entries, mappings = {} }) {
  const paths =
    entries ?? Object.entries(mappings).flatMap(([kind, values]) => [values].flat().map((path) => ({ kind, path })));
  return { name, repository: url, mode: setup, entries: paths };
}

export function toRegistryDocument(definitions) {
  return { catalog_version: 1, sources: definitions.map(persistedCatalog) };
}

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
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  try {
    await rename(temporary, filePath);
  } finally {
    await rm(temporary, { force: true });
  }
}

function createRegistryStore(filePath) {
  async function encode(definitions) {
    return Array.isArray(await readRegistry(filePath)) ? definitions : toRegistryDocument(definitions);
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
  const readCatalogRepository = createCatalogRepositoryReader(join(indexDirectory, 'repositories'));
  const { catalogDefinitions, catalogIndex: catalogRegistryIndex } = createCatalogManagementAdapter({
    storage,
    refreshIndex,
    async readStatus(definition) {
      const index = await readCatalogIndex(paths.read(definition), definition);
      const head = await readCatalogRepository.head(definition);
      return {
        freshness: index.source_ref.toLowerCase() === head ? 'current' : 'outdated',
        resourceCount: countIndexedPackages(index),
      };
    },
  });
  return {
    catalogDefinitionsFile,
    catalogIdForName: canonicalId,
    indexDirectory,
    catalogDefinitions,
    catalogRegistryIndex,
    catalogIndex: createCatalogIndexReader({ catalogDefinitions, indexDirectory, indexFileFor: paths.read }),
    indexFileFor: paths.read,
    indexWriteFileFor: paths.canonical,
    encodeDefinitions: storage.encode,
    removeCatalogIndex: paths.remove,
    readCatalogRepository,
    refreshIndex,
  };
}
