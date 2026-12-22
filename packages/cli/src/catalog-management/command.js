import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  CATALOG_PRESETS,
  catalogRepositoryId,
  registryCatalog,
} from '@grasdouble/kitia-application/catalog-management';
import { toRegistryDocument } from '@grasdouble/kitia-node-adapters/catalog-management';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import {
  addConfiguredCatalog,
  exportConfiguredCatalogs,
  importConfiguredCatalogs,
  listConfiguredCatalogs,
  removeConfiguredCatalog,
} from './index.js';

const usage = `Usage: kitia catalog <list|add|remove|refresh|import|export>\n`;
const key = (name) => name.toUpperCase();

function ensureCount(args, expected) {
  if (args.length !== expected) throw invalidArgument(usage.trimEnd());
}

async function selectCatalog(name, ctx) {
  const definitions = await ctx.catalogDefinitions.list();
  const definition = definitions.find((item) => key(item.name) === key(name));
  if (!definition) throw Object.assign(new Error(`Unknown catalog: ${name}`), { code: 'CATALOG_UNAVAILABLE' });
  return definition;
}

function definitionFor(source, ctx) {
  const { name, repository: url, mode: setup, entries } = registryCatalog(source);
  return { id: ctx.catalogIdForName(name), name, url, setup, entries };
}

async function list(args, ctx) {
  ensureCount(args, 0);
  const { catalogs } = await listConfiguredCatalogs({}, ctx);
  for (const { name, url } of catalogs) ctx.stdout.write(`${name}\t${url}\n`);
  return 0;
}

function sourceToAdd(args) {
  if (args.length === 2) return { name: args[0], repository: args[1] };
  ensureCount(args, 1);
  const preset = CATALOG_PRESETS.find(({ id }) => id === args[0]);
  if (!preset) throw invalidArgument(`Unknown catalog preset: ${args[0]}`);
  return { name: preset.name, repository: preset.url };
}

function repositoryKey(url) {
  return url
    .toUpperCase()
    .replace(/\/+$/, '')
    .replace(/\.GIT$/, '');
}

async function add(args, ctx) {
  const definition = definitionFor(sourceToAdd(args), ctx);
  const definitions = await ctx.catalogDefinitions.list();
  const repository = catalogRepositoryId(definition.url);
  if (definitions.some(({ name }) => key(name) === key(definition.name)))
    throw new Error(`Catalog already exists: ${definition.name}`);
  if (definitions.some(({ url }) => repositoryKey(url) === repositoryKey(definition.url))) {
    throw new Error(`Catalog repository is already registered: ${repository}`);
  }
  await ctx.refreshIndex(definition);
  await addConfiguredCatalog(definition, ctx);
  ctx.stdout.write(`Added catalog ${definition.name} (${repository}).\n`);
  return 0;
}

async function remove(args, ctx) {
  ensureCount(args, 1);
  const definition = await selectCatalog(args[0], ctx);
  await removeConfiguredCatalog(definition.id, ctx);
  await ctx.removeCatalogIndex(definition);
  ctx.stdout.write(`Removed user catalog ${definition.name}.\n`);
  return 0;
}

async function refreshOne(definition, ctx) {
  try {
    const result = await ctx.catalogRegistryIndex.refresh(definition.id);
    ctx.stdout.write(`Refreshed catalog ${definition.name} · ${result.resources} resources indexed.\n`);
    return 0;
  } catch (error) {
    ctx.stderr.write(`Catalog refresh failed for ${definition.name}: ${error.message}\n`);
    return 1;
  }
}

async function refresh(args, ctx) {
  const { options, positionals } = parseOptions(args, { all: 'flag' });
  ensureCount(positionals, options.all ? 0 : 1);
  const selected = options.all ? await ctx.catalogDefinitions.list() : [await selectCatalog(positionals[0], ctx)];
  if (!selected.length) throw new Error('No user catalogs are configured to refresh');
  let status = 0;
  for (const definition of selected) status |= await refreshOne(definition, ctx);
  return status;
}

async function exportConfig(args, ctx) {
  ensureCount(args, 1);
  const { catalogs } = await exportConfiguredCatalogs({}, ctx);
  await writeFile(resolve(ctx.cwd, args[0]), `${JSON.stringify(toRegistryDocument(catalogs), null, 2)}\n`);
  ctx.stdout.write(`Exported catalog configuration to ${args[0]}.\n`);
  return 0;
}

function readImport(document, ctx) {
  if (document?.catalog_version !== 1 || !Array.isArray(document.sources))
    throw invalidArgument('Unsupported catalog configuration');
  return document.sources.map((source) => definitionFor(source, ctx));
}

async function importConfig(args, ctx) {
  ensureCount(args, 1);
  const document = JSON.parse(await readFile(resolve(ctx.cwd, args[0]), 'utf8'));
  const catalogs = readImport(document, ctx);
  const { imported, conflicts } = await importConfiguredCatalogs({ version: 1, catalogs }, ctx);
  const byId = new Map(catalogs.map((catalog) => [catalog.id, catalog]));
  ctx.stdout.write(`Catalog import: ${imported.length} added, ${conflicts.length} ignored.\n`);
  for (const { catalog } of conflicts)
    ctx.stdout.write(`Ignored: ${byId.get(catalog).name} · catalog or repository already configured.\n`);
  let status = 0;
  for (const id of imported) {
    const catalog = byId.get(id);
    ctx.stdout.write(`Added: ${catalog.name}\n`);
    status |= await refreshOne(catalog, ctx);
  }
  return status;
}

const handlers = new Map(Object.entries({ list, add, remove, refresh, export: exportConfig, import: importConfig }));

export function runCatalogArgv([command, ...args], ctx) {
  if (command === '--help' || command === '-h') {
    ctx.stdout.write(usage);
    return 0;
  }
  const handler = handlers.get(command);
  if (!handler) throw invalidArgument(usage.trimEnd());
  return handler(args, ctx);
}
