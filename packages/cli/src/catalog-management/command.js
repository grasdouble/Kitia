import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  addIndexedCatalog,
  catalogDefinition,
  exportCatalogConfiguration,
  importIndexedCatalogs,
  listCatalogs,
  removeIndexedCatalog,
} from '@grasdouble/kitia-application/catalog-management';
import { CATALOG_PRESETS, catalogRepositoryId } from '@grasdouble/kitia-domain/catalog-management';
import { readImportText } from '@grasdouble/kitia-node-adapters/catalog-management';

import { invalidArgument, parseOptions } from '../command-line/options.js';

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

async function list(args, ctx) {
  ensureCount(args, 0);
  const { catalogs } = await listCatalogs({}, ctx);
  for (const { name, url } of catalogs) ctx.stdout.write(`${name}\t${url}\n`);
  return 0;
}

function sourceToAdd(args) {
  if (args.length === 2) return { name: args[0], repository: args[1] };
  ensureCount(args, 1);
  const preset = CATALOG_PRESETS.find(({ id }) => id === args[0]);
  if (!preset) throw invalidArgument(`Unknown catalog preset: ${args[0]}`);
  return { name: preset.catalogName, repository: preset.url };
}

async function add(args, ctx) {
  const definition = catalogDefinition(sourceToAdd(args), ctx.catalogIdForName);
  await addIndexedCatalog(definition, ctx);
  ctx.stdout.write(`Added catalog ${definition.name} (${catalogRepositoryId(definition.url)}).\n`);
  return 0;
}

async function remove(args, ctx) {
  ensureCount(args, 1);
  const { id } = await selectCatalog(args[0], ctx);
  const { catalog } = await removeIndexedCatalog(id, ctx);
  ctx.stdout.write(`Removed user catalog ${catalog}.\n`);
  return 0;
}

function writeRefreshed(name, resources, ctx) {
  ctx.stdout.write(`Refreshed catalog ${name} · ${resources} resources indexed.\n`);
}

function writeRefreshFailure(name, message, ctx) {
  ctx.stderr.write(`Catalog refresh failed for ${name}: ${message}\n`);
}

async function refreshOne(definition, ctx) {
  try {
    const result = await ctx.catalogRegistryIndex.refresh(definition.id);
    writeRefreshed(definition.name, result.resources, ctx);
    return 0;
  } catch (error) {
    writeRefreshFailure(definition.name, error.message, ctx);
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
  const document = await exportCatalogConfiguration({}, ctx);
  await writeFile(resolve(ctx.cwd, args[0]), `${JSON.stringify(document, null, 2)}\n`);
  ctx.stdout.write(`Exported catalog configuration to ${args[0]}.\n`);
  return 0;
}

async function readImport(file) {
  const document = JSON.parse(await readImportText(file, 'Catalog configuration'));
  if (document?.catalog_version !== 1 || !Array.isArray(document.sources))
    throw invalidArgument('Unsupported catalog configuration');
  return document;
}

async function importConfig(args, ctx) {
  ensureCount(args, 1);
  const document = await readImport(resolve(ctx.cwd, args[0]));
  const { added, ignored, refreshed, refreshFailures } = await importIndexedCatalogs(document, ctx);
  ctx.stdout.write(`Catalog import: ${added.length} added, ${ignored.length} ignored.\n`);
  for (const { name, reason } of ignored) ctx.stdout.write(`Ignored: ${name} · ${reason}\n`);
  for (const name of added) {
    ctx.stdout.write(`Added: ${name}\n`);
    const indexed = refreshed.find((catalog) => catalog.name === name);
    if (indexed) writeRefreshed(name, indexed.count, ctx);
    else writeRefreshFailure(name, refreshFailures.find((catalog) => catalog.name === name).message, ctx);
  }
  return refreshFailures.length ? 1 : 0;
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
