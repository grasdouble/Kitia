import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, posix } from 'node:path';

import { spdxExpression } from '@grasdouble/kitia-domain/catalogs';

export { createCatalogIndexRefresher, createCatalogRepositoryReader } from './refresh.js';

const MAX_INDEX_BYTES = 2 * 1024 * 1024;
const RESOURCE_STATUSES = new Set(['experimental', 'stable', 'deprecated']);
const RESOURCE_KINDS = new Set(['skill', 'agent', 'instruction']);
const PLUGIN_CLIENTS = new Set(['claude', 'copilot', 'omp']);

function requiredString(value, label) {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`Invalid ${label}`);
  return value;
}

function safeRelativePath(value, label) {
  requiredString(value, label);
  if (value.includes('\\') || value.includes('\0') || posix.isAbsolute(value)) throw new Error(`Invalid ${label}`);
  const parts = value.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new Error(`Invalid ${label}`);
  return value;
}

function requiredRecord(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value;
}

function unsupportedFormat(message, code) {
  return Object.assign(new Error(message), { code });
}

function validateIndexIdentity(index, definition) {
  const { catalog_version: version, catalog_name: name } = index;
  if (Number.isSafeInteger(version) && version > 1) {
    throw unsupportedFormat(
      `Catalog index version ${version} is not supported by this CLI (supported: 1)`,
      'UNSUPPORTED_CATALOG_VERSION',
    );
  }
  if (version !== 1 || name !== definition.name) throw new Error('Catalog index identity mismatch');
}

function validateIndexPin(index) {
  requiredString(index.source_repository, 'source_repository');
  if (typeof index.source_ref !== 'string' || !/^[a-f\d]{40}$/i.test(index.source_ref))
    throw new Error('Invalid source_ref');
}

function validateIndexEntries(index) {
  if (!Array.isArray(index.resources) || (index.plugins !== undefined && !Array.isArray(index.plugins)))
    throw new Error('Invalid index entries');
}

function validateIndex(value, definition) {
  const index = requiredRecord(value, 'index object');
  validateIndexIdentity(index, definition);
  validateIndexPin(index);
  validateIndexEntries(index);
  return index;
}

function applyToValue(value) {
  // Indexes of earlier versions can hold a single pattern as text.
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((pattern) => typeof pattern === 'string');
  throw new Error('Invalid applyTo');
}

function resourceIdentity(resource) {
  const value = requiredRecord(resource, 'resource entry');
  const id = safeRelativePath(value.id, 'resource id');
  if (typeof value.kind !== 'string') throw new Error('Invalid resource kind');
  if (!RESOURCE_KINDS.has(value.kind)) throw unsupportedFormat('Invalid resource kind', 'UNSUPPORTED_RESOURCE_KIND');
  return { value, id };
}

function metadataDetails(resource) {
  if (
    resource.tags !== undefined &&
    (!Array.isArray(resource.tags) || resource.tags.some((tag) => typeof tag !== 'string'))
  )
    throw new Error('Invalid resource tags');
  if (resource.status !== undefined && !RESOURCE_STATUSES.has(resource.status))
    throw new Error('Invalid resource status');
  return {
    ...(resource.tags === undefined ? {} : { tags: resource.tags }),
    ...(resource.status === undefined ? {} : { status: resource.status }),
  };
}

function resourceDetails(resource) {
  const applyTo = resource.applyTo ?? resource.apply_to;
  return {
    ...metadataDetails(resource),
    ...(applyTo === undefined ? {} : { applyTo: applyToValue(applyTo) }),
  };
}

// Taken from the declared license, as an index saved by another version or by an import may lack `license_spdx`.
function licenseDetails(resource) {
  const licenseStatus = requiredString(resource.license_status, 'resource license_status');
  const licenseSpdx = spdxExpression(licenseStatus);
  return { licenseStatus, ...(licenseSpdx ? { licenseSpdx } : {}) };
}

const discoveryMetadata = [
  'owner',
  'category',
  'use_when',
  'example',
  'expected_output',
  'prerequisites',
  'limitations',
  'deprecation_reason',
  'replacement',
  'apply_to',
  'source_tree',
  'destination_digests',
];

function retainedDescriptionFields(resource) {
  const fields = {};
  for (const key of discoveryMetadata) {
    if (Object.hasOwn(resource, key)) fields[key] = resource[key];
  }
  if (typeof fields.apply_to === 'string') fields.apply_to = [fields.apply_to];
  return fields;
}

function resourceRecord(resource, index, catalog) {
  const { value, id } = resourceIdentity(resource);
  const sourcePath = safeRelativePath(value.source_path, 'resource source_path');
  const isSkill = value.kind === 'skill';
  const skillDirectory = isSkill && !sourcePath.endsWith('/SKILL.md');
  return {
    catalog,
    kind: value.kind,
    id,
    name: id.split('/').at(-1),
    description: requiredString(value.description, 'resource description'),
    ...licenseDetails(value),
    sourceRepository: index.source_repository,
    sourceRef: index.source_ref,
    ref: index.source_ref,
    path: skillDirectory ? sourcePath : posix.dirname(sourcePath),
    entry: isSkill ? 'SKILL.md' : posix.basename(sourcePath),
    ...retainedDescriptionFields(value),
    ...resourceDetails(value),
  };
}

function pluginIdentity(plugin) {
  const value = requiredRecord(plugin, 'plugin entry');
  const client = requiredString(value.client, 'plugin client');
  const id = requiredString(value.id, 'plugin id');
  const marketplace = requiredString(value.marketplace, 'plugin marketplace');
  const [name, suffix, ...rest] = id.split('@');
  if (!PLUGIN_CLIENTS.has(client) || !name || suffix !== marketplace || rest.length)
    throw new Error('Invalid plugin identity');
  return { value, client, id, name, marketplace };
}

function pluginSourcePath(value) {
  return value === '.' ? value : safeRelativePath(value, 'plugin sourcePath');
}

function pluginDetails(plugin) {
  return {
    ...metadataDetails(plugin),
    ...(plugin.sourcePath === undefined ? {} : { packagePath: pluginSourcePath(plugin.sourcePath) }),
    ...(plugin.version === undefined ? {} : { version: requiredString(plugin.version, 'plugin version') }),
    ...(plugin.description === undefined
      ? {}
      : { description: requiredString(plugin.description, 'plugin description') }),
  };
}

function pluginRecord(plugin, index, catalog) {
  const { value, client, id, name, marketplace } = pluginIdentity(plugin);
  return {
    kind: 'plugin',
    catalog,
    client,
    id,
    name,
    marketplace,
    repository: index.source_repository,
    sourceRepository: index.source_repository,
    sourceRef: index.source_ref,
    ref: index.source_ref,
    ...pluginDetails(value),
  };
}

export async function readCatalogIndex(file, definition) {
  const size = (await stat(file)).size;
  if (size > MAX_INDEX_BYTES) throw new Error('Catalog index exceeds 2 MiB');
  const contents = await readFile(file, 'utf8');
  if (Buffer.byteLength(contents, 'utf8') > MAX_INDEX_BYTES) throw new Error('Catalog index exceeds 2 MiB');
  return validateIndex(JSON.parse(contents), definition);
}

async function recordsForDefinition(definition, indexDirectory, indexFileFor) {
  const id = safeRelativePath(definition.id, 'catalog id');
  if (id.includes('/')) throw new Error('Invalid catalog id');
  const file = indexFileFor ? indexFileFor(definition) : join(indexDirectory, `${id}.json`);
  if (typeof file !== 'string' || !basename(file)) throw new Error('Invalid catalog index path');
  const index = await readCatalogIndex(file, definition);
  return [
    ...index.resources.map((resource) => resourceRecord(resource, index, definition.name)),
    ...(index.plugins ?? []).map((plugin) => pluginRecord(plugin, index, definition.name)),
  ];
}

async function collectCatalog(definition, indexDirectory, indexFileFor, state) {
  try {
    const resources = await recordsForDefinition(definition, indexDirectory, indexFileFor);
    state.resources.push(...resources);
    if (resources.length === 0) state.empty.push(definition.name);
  } catch (error) {
    state.unavailable.push({ catalog: definition.name, error });
  }
}

export function createCatalogIndexReader({ catalogDefinitions, indexDirectory, indexFileFor }) {
  return {
    async read(catalog) {
      const configured = await catalogDefinitions.list();
      const definitions = catalog
        ? configured.filter(({ name }) => name.toUpperCase() === catalog.toUpperCase())
        : configured;
      const state = { resources: [], unavailable: [], empty: [] };
      for (const definition of definitions) {
        await collectCatalog(definition, indexDirectory, indexFileFor, state);
      }
      return state;
    },
  };
}
