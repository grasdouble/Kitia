import { posix } from 'node:path';

import { filterCatalogResources, unavailableCatalogCode } from '@grasdouble/kitia-domain/catalogs';

import { parseOptions, invalidArgument } from '../command-line/options.js';
import { writeJson } from '../command-line/output.js';

const kinds = new Set(['skill', 'agent', 'instruction', 'plugin']);
const statuses = new Set(['experimental', 'stable', 'deprecated']);
const catalogName = (value) => value.toLocaleLowerCase();
const terminalText = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, ' ');
const optionsSpec = {
  catalog: 'value',
  kind: 'value',
  tag: 'value',
  status: 'value',
  license: 'value',
  json: 'flag',
};

function scoreValue(value, word, weight) {
  if (!value) return 0;
  const text = String(value).toLocaleLowerCase();
  if (text === word) return weight * 3;
  if (text.startsWith(word)) return weight * 2;
  return text.includes(word) ? weight : 0;
}

function relevance(resource, words) {
  let total = 0;
  for (const word of words) {
    let score = Math.max(
      scoreValue(resource.id, word, 100),
      scoreValue(resource.name, word, 100),
      scoreValue(resource.category, word, 35),
      scoreValue(resource.owner, word, 35),
      scoreValue(resource.description, word, 20),
      scoreValue(resource.use_when, word, 20),
      scoreValue(resource.catalog, word, 10),
      scoreValue(resource.kind, word, 10),
      scoreValue(resource.status, word, 10),
      scoreValue(resource.licenseStatus, word, 10),
      scoreValue(resource.sourceRepository, word, 10),
      scoreValue(resource.repository, word, 10),
      scoreValue(resource.entry, word, 10),
      scoreValue(resource.path, word, 10),
      scoreValue(resource.packagePath, word, 10),
      scoreValue(resource.marketplace, word, 10),
      scoreValue(resource.client, word, 35),
    );
    for (const tag of resource.tags ?? []) score = Math.max(score, scoreValue(tag, word, 60));
    if (!score) return 0;
    total += score;
  }
  return total;
}

function discoveryQuery(command, positionals) {
  if (command === 'list') {
    if (positionals.length) throw invalidArgument('Usage: kitia list [options]');
    return '';
  }
  if (positionals.length !== 1 || !positionals[0]) throw invalidArgument('Usage: kitia search <query> [options]');
  return positionals[0];
}

function validateOptions(command, args) {
  const { positionals, options } = parseOptions(args, optionsSpec);
  const query = discoveryQuery(command, positionals);
  if (options.kind && !kinds.has(options.kind)) throw invalidArgument(`Unknown kind: ${options.kind}`);
  if (options.status && !statuses.has(options.status)) throw invalidArgument(`Unknown status: ${options.status}`);
  return { ...options, query };
}

function warnUnavailable(snapshot, { json }, stderr) {
  for (const { catalog, error } of snapshot.unavailable) {
    const message = `Catalog ${catalog} is unavailable: ${error.message}`;
    if (json) stderr.write(`${JSON.stringify({ code: unavailableCatalogCode(error), catalog, message })}\n`);
    else stderr.write(`Warning: ${terminalText(message)}\n`);
  }
}

function nativeListRecord({ id, catalog, repository, ref, client, marketplace, version, description, packagePath }) {
  return {
    kind: 'plugin',
    catalog,
    repository,
    ref,
    client,
    id,
    marketplace,
    description,
    version,
    sourcePath: packagePath,
  };
}

function listRecord(resource) {
  if (resource.kind === 'plugin') return nativeListRecord(resource);
  const {
    name: _name,
    path,
    entry,
    ref: _ref,
    applyTo: _applyTo,
    licenseStatus,
    licenseSpdx,
    sourceRepository,
    sourceRef,
    ...metadata
  } = resource;
  return {
    ...metadata,
    source_repository: sourceRepository,
    source_ref: sourceRef,
    source_path: resource.kind === 'skill' ? path : posix.join(path, entry),
    license_status: licenseStatus,
    license_spdx: licenseSpdx,
  };
}

function discoveryResources(snapshot, options) {
  const filtered = filterCatalogResources(snapshot.resources, {
    kind: options.kind,
    tag: options.tag,
    status: options.status,
    license: options.license,
  }).filter((resource) => !options.catalog || catalogName(resource.catalog) === catalogName(options.catalog));
  const words = options.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return filtered;
  return filtered
    .map((resource, index) => ({ resource, index, score: relevance(resource, words) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ resource }) => resource);
}

function humanList(resources, stdout) {
  if (!resources.length) {
    stdout.write('No matching resources.\n');
    return;
  }
  for (const resource of resources) {
    const detail =
      resource.kind === 'plugin'
        ? [resource.client, resource.version, resource.description].filter(Boolean).join(' · ')
        : resource.description;
    stdout.write(
      `${resource.kind}\t${terminalText(resource.id)}\t${terminalText(resource.catalog)}${detail ? `\t${terminalText(detail)}` : ''}\n`,
    );
  }
}

export async function runDiscoveryCommand(command, args, ctx) {
  if (!['list', 'search'].includes(command)) throw invalidArgument(`Unsupported discovery command: ${command}`);
  const options = validateOptions(command, args);
  const snapshot = await ctx.catalogIndex.read(options.catalog);
  if (options.catalog && !snapshot.resources.length && !snapshot.empty.length && !snapshot.unavailable.length) {
    throw invalidArgument(`Unknown catalog: ${options.catalog}`);
  }
  const resources = discoveryResources(snapshot, options);
  if (options.json) writeJson(ctx.stdout, resources.map(listRecord));
  else humanList(resources, ctx.stdout);
  warnUnavailable(snapshot, options, ctx.stderr);
  return snapshot.unavailable.length ? 1 : 0;
}
