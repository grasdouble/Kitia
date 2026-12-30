import {
  inspectSource,
  listPluginSourceRevisions,
  listStandaloneSourceVersions,
} from '@grasdouble/kitia-application/source-inspection';

import { parseOptions, invalidArgument } from '../command-line/options.js';
import { writeJson } from '../command-line/output.js';
import { unavailableCatalog } from '../command-line/resources.js';
import { auditLines } from './audit.js';

const standaloneKinds = new Set(['skill', 'agent', 'instruction']);
const pluginClients = new Set(['claude', 'copilot', 'omp']);
const nameKey = (name) => name.toLocaleLowerCase();
const terminalText = (value) => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, ' ');
const inspectionOptions = {
  catalog: 'value',
  kind: 'value',
  client: 'value',
  path: 'value',
  ref: 'value',
  version: 'value',
  audit: 'flag',
  json: 'flag',
  'non-interactive': 'flag',
};

function writeWarnings(snapshot, stderr) {
  for (const { catalog, error } of snapshot.unavailable) {
    stderr.write(`Warning: catalog ${terminalText(catalog)} is unavailable: ${terminalText(error.message)}\n`);
  }
}

function resourceMatches(resource, { kind, id, catalog }) {
  return (
    (kind ? resource.kind === kind : standaloneKinds.has(resource.kind)) &&
    (resource.id === id || resource.name === id) &&
    (!catalog || nameKey(resource.catalog) === nameKey(catalog))
  );
}

function pluginPackageKey(resource) {
  return `${nameKey(resource.catalog)}\0${resource.packagePath ?? ''}\0${resource.ref ?? ''}`;
}

function groupCandidates(candidates) {
  const groups = new Map();
  for (const resource of candidates) {
    const key =
      resource.kind === 'plugin'
        ? pluginPackageKey(resource)
        : `${resource.kind}\0${nameKey(resource.catalog)}\0${resource.id}`;
    if (!groups.has(key)) groups.set(key, resource);
  }
  return [...groups.values()];
}

async function selectedSnapshot(ctx, catalog) {
  const snapshot = await ctx.catalogIndex.read(catalog);
  if (catalog) {
    const unavailable = snapshot.unavailable.find((entry) => nameKey(entry.catalog) === nameKey(catalog));
    if (unavailable) throw unavailableCatalog(catalog, unavailable.error);
    if (!snapshot.resources.length && !snapshot.empty.length) throw invalidArgument(`Unknown catalog: ${catalog}`);
  }
  writeWarnings(snapshot, ctx.stderr);
  return snapshot;
}

function chooseStandalone(grouped, ctx, query) {
  if (!grouped.length)
    throw Object.assign(new Error(`Resource not found: ${query.id}`), { code: 'RESOURCE_NOT_FOUND' });
  if (grouped.length === 1) return grouped[0];
  if (ctx.chooseResource && !query.nonInteractive) return ctx.chooseResource(grouped);
  const catalogs = [...new Set(grouped.map(({ catalog }) => catalog))];
  throw Object.assign(
    new Error(`Resource '${query.id}' is ambiguous across ${catalogs.join(', ')}; specify its kind or catalog.`),
    { code: 'AMBIGUOUS_RESOURCE' },
  );
}

async function selectResource(ctx, query) {
  const snapshot = await selectedSnapshot(ctx, query.catalog);
  const candidates = snapshot.resources.filter((resource) => resourceMatches(resource, query));
  return {
    resource: await chooseStandalone(groupCandidates(candidates), ctx, query),
    status: snapshot.unavailable.length ? 1 : 0,
  };
}

function standaloneKind(kind) {
  if (kind && !standaloneKinds.has(kind)) throw invalidArgument(`Unknown kind: ${kind}`);
  return kind;
}

function splitSelection(positionals, options, command) {
  const [first, second, ...extra] = positionals;
  if (extra.length || !first) throw invalidArgument(`Usage: kitia ${command} [<kind>] <id> [options]`);
  if (!second) return { id: first, kind: standaloneKind(options.kind) };
  if (options.kind) throw invalidArgument('Specify the resource kind only once');
  return { id: second, kind: standaloneKind(first) };
}

// Where the resource is in its repository, at a commit.
function originLines({ kind, sourceRepository, sourceRef, path, entry, packagePath }, ref = sourceRef) {
  const located = kind === 'agent' || kind === 'instruction' ? [path, entry] : [packagePath ?? path];
  const sourcePath = located.filter((part) => part && part !== '.').join('/');
  const repository = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(
    sourceRepository ?? '',
  )?.[1];
  const place = [repository ?? sourceRepository, sourcePath].filter(Boolean).join('/');
  const address = encodeURI(sourcePath).replace(/[?#]/g, encodeURIComponent);
  return [
    `source: ${place}@${ref}`,
    ...(repository
      ? [`upstream: https://github.com/${[repository, 'tree', ref, address].filter(Boolean).join('/')}`]
      : []),
  ];
}

function printOrigin(resource, stdout, ref) {
  for (const line of originLines(resource, ref)) stdout.write(`${terminalText(line)}\n`);
}

function printResource(resource, stdout) {
  stdout.write(`${resource.kind}: ${terminalText(resource.catalog)}:${terminalText(resource.id)}\n`);
  for (const key of [
    'name',
    'description',
    'client',
    'version',
    'status',
    'licenseStatus',
    'licenseSpdx',
    'ref',
    'packagePath',
  ]) {
    if (resource[key] !== undefined) stdout.write(`${key}: ${terminalText(resource[key])}\n`);
  }
  printOrigin(resource, stdout);
}

function printAudit(audit, stdout) {
  stdout.write(`Audit: ${audit.complete ? 'complete' : 'incomplete'}; ${audit.findings.length} finding(s)\n`);
  for (const line of auditLines(audit)) stdout.write(`  ${terminalText(line)}\n`);
}

function printPreview(inspection, stdout, audit = true) {
  stdout.write(
    `Preview: ${terminalText(inspection.resource.catalog)}:${inspection.resource.kind}:${terminalText(inspection.resource.id)} @ ${terminalText(inspection.ref)}\n`,
  );
  printOrigin(inspection.resource, stdout, inspection.ref);
  for (const file of inspection.files) {
    const contents = terminalText(file.contents);
    stdout.write(`\n--- ${terminalText(file.path)} ---\n${contents}${contents.endsWith('\n') ? '' : '\n'}`);
  }
  if (audit && inspection.audit) printAudit(inspection.audit, stdout);
}

function uniquePrefixes(revisions) {
  return revisions.map(({ sha }) => {
    let length = 7;
    while (length < 40 && revisions.some((entry) => entry.sha !== sha && entry.sha.startsWith(sha.slice(0, length)))) {
      length += 1;
    }
    return sha.slice(0, length);
  });
}

function printStandaloneHistory(resource, versions, stdout) {
  stdout.write(
    `Commit history for ${terminalText(resource.catalog)}:${resource.kind}:${terminalText(resource.id)} (up to 500 newest commits; date is commit committer date):\n`,
  );
  const prefixes = uniquePrefixes(versions);
  versions.forEach((version, index) => {
    stdout.write(`${prefixes[index]}  ${version.date.slice(0, 10)}  ${terminalText(version.subject)}\n`);
  });
  if (!versions.length) stdout.write('No commits found for this resource path.\n');
}

function printPluginHistory(resource, revisions, stdout) {
  stdout.write(
    `Commit history for ${terminalText(resource.catalog)}:plugin:${terminalText(resource.id)} (up to 256 newest package commits):\n`,
  );
  for (const { prefix, date, subject, versions } of revisions) {
    stdout.write(
      `${prefix}  ${date.slice(0, 10)}  ${terminalText(versions.join(', ') || 'Version not declared')}  ${terminalText(subject)}\n`,
    );
  }
  if (!revisions.length) stdout.write('No commits found for this package path.\n');
}

function resolvePluginRevision(revisions, { ref, version }) {
  if (ref) {
    const matches = revisions.filter(({ sha }) => sha.startsWith(ref.toLowerCase()));
    if (matches.length !== 1) {
      throw Object.assign(
        new Error(
          matches.length
            ? `Commit prefix '${ref}' is ambiguous.`
            : `Commit prefix '${ref}' was not found in package history.`,
        ),
        { code: matches.length ? 'AMBIGUOUS_RESOURCE' : 'RESOURCE_NOT_FOUND' },
      );
    }
    return matches[0].sha;
  }
  if (!version) return undefined;
  const matches = revisions.filter((entry) => entry.versions.includes(version));
  const trees = new Set(matches.map(({ tree }) => tree ?? ''));
  if (!matches.length)
    throw Object.assign(new Error(`Version '${version}' was not found in the indexed plugin history.`), {
      code: 'RESOURCE_NOT_FOUND',
    });
  if (trees.size > 1) {
    throw Object.assign(
      new Error(
        `Version '${version}' matches different package contents: ${matches.map(({ prefix }) => prefix).join(', ')}. Choose a commit with --ref.`,
      ),
      { code: 'AMBIGUOUS_RESOURCE' },
    );
  }
  return matches[0].sha;
}

async function selectPlugin(ctx, id, options) {
  if (!options.catalog) throw invalidArgument('Catalog plugin inspection requires --catalog <catalog>');
  if (options.client && !pluginClients.has(options.client))
    throw invalidArgument('--client must be claude, copilot, or omp');
  const snapshot = await selectedSnapshot(ctx, options.catalog);
  const query = { catalog: options.catalog, kind: 'plugin', id };
  const candidates = snapshot.resources.filter(
    (resource) =>
      resourceMatches(resource, query) &&
      (!options.client || resource.client === options.client) &&
      (!options.path || resource.packagePath === options.path),
  );
  const grouped = groupCandidates(candidates);
  if (!grouped.length) throw Object.assign(new Error(`Plugin not found: ${id}`), { code: 'RESOURCE_NOT_FOUND' });
  if (grouped.length > 1) {
    throw Object.assign(new Error(`Multiple plugin packages match '${id}'. Specify --path <package-path>.`), {
      code: 'AMBIGUOUS_RESOURCE',
    });
  }
  return grouped[0];
}

async function writePluginHistory(resource, sourceInspection, options, stdout) {
  const revisions = await listPluginSourceRevisions(resource, { sourceInspection });
  if (options.json)
    writeJson(
      stdout,
      revisions.map(({ tree: _tree, ...revision }) => revision),
    );
  else printPluginHistory(resource, revisions, stdout);
}

async function writePluginPreview(resource, sourceInspection, options, stdout) {
  const historical = options.ref || options.version;
  const revisions = historical ? await listPluginSourceRevisions(resource, { sourceInspection }) : [];
  const ref = resolvePluginRevision(revisions, options) ?? resource.ref;
  const inspection = await inspectSource(resource, { ref, sourceInspection });
  printPreview(inspection, stdout, options.audit === true);
}

function validateRevisionFlags({ ref, version }) {
  if (ref && version) throw invalidArgument('Select either --ref or --version, not both');
  if (ref && !/^[\da-f]{7,40}$/i.test(ref)) {
    throw invalidArgument('--ref must be a 7- to 40-character hexadecimal SHA prefix');
  }
}

function pluginId(command, [id, ...extra], options) {
  if (!id || extra.length) throw invalidArgument(`Usage: kitia ${command} plugin <id> --catalog <catalog>`);
  if (options.kind && options.kind !== 'plugin') throw invalidArgument('Plugin inspection requires --kind plugin');
  validateRevisionFlags(options);
  return id;
}

async function runPluginInspection(command, positionals, options, ctx) {
  const resource = await selectPlugin(ctx, pluginId(command, positionals, options), options);
  if (command === 'show') {
    printResource(resource, ctx.stdout);
    return 0;
  }
  if (!resource.packagePath)
    throw invalidArgument('Catalog plugin inspection requires a verified package path in the indexed repository');
  const sourceInspection = ctx.sourceFor(resource);
  const render = command === 'versions' ? writePluginHistory : writePluginPreview;
  await render(resource, sourceInspection, options, ctx.stdout);
  return 0;
}

const pluginFlags = {
  versions: ['client', 'path', 'json'],
  preview: ['client', 'path', 'ref', 'version', 'audit'],
  show: ['client', 'path'],
};
const standaloneFlags = { versions: [], preview: ['audit'], show: [] };

function validateInspectionFlags(command, options, pluginMode) {
  const extraFlags = pluginMode ? pluginFlags : standaloneFlags;
  const allowed = new Set(['catalog', 'non-interactive', ...extraFlags[command]]);
  if (command !== 'versions') allowed.add('kind');
  for (const key of Object.keys(options)) {
    if (!allowed.has(key))
      throw invalidArgument(`Option --${key} is not valid for ${command}${pluginMode ? ' plugin' : ''}`);
  }
}

function printPluginHelp(command, args, stdout) {
  if (args.length !== 2 || args[0] !== 'plugin' || !['-h', '--help'].includes(args[1])) return false;
  const options = { preview: ' [--version <version> | --ref <sha>] [--audit]', versions: ' [--json]' };
  stdout.write(
    `Usage: kitia ${command} plugin <id> --catalog <catalog> [--client <client>] [--path <package-path>]${options[command] ?? ''}\n`,
  );
  return true;
}

function standaloneSelection(command, positionals, options) {
  if (command !== 'versions') return splitSelection(positionals, options, command);
  if (positionals.length !== 2 || !standaloneKinds.has(positionals[0])) {
    throw invalidArgument('Usage: kitia versions <kind> <id> [--catalog <catalog>]');
  }
  return { kind: positionals[0], id: positionals[1] };
}

async function writeStandaloneInspection(command, resource, options, ctx) {
  if (command === 'show') return printResource(resource, ctx.stdout);
  const sourceInspection = ctx.sourceFor(resource);
  if (command === 'versions') {
    return printStandaloneHistory(
      resource,
      await listStandaloneSourceVersions(resource, { sourceInspection }),
      ctx.stdout,
    );
  }
  printPreview(await inspectSource(resource, { sourceInspection }), ctx.stdout, options.audit === true);
}

export async function runCatalogInspectionCommand(command, args, ctx) {
  if (printPluginHelp(command, args, ctx.stdout)) return 0;
  const { positionals, options } = parseOptions(args, inspectionOptions);
  const positionalPlugin = positionals[0] === 'plugin';
  const pluginMode = positionalPlugin || options.kind === 'plugin';
  validateInspectionFlags(command, options, pluginMode);
  if (pluginMode)
    return runPluginInspection(command, positionalPlugin ? positionals.slice(1) : positionals, options, ctx);

  const selector = standaloneSelection(command, positionals, options);
  const { resource, status } = await selectResource(ctx, {
    ...selector,
    catalog: options.catalog,
    nonInteractive: options['non-interactive'],
  });
  if (resource) await writeStandaloneInspection(command, resource, options, ctx);
  return status;
}
