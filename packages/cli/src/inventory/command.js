import { posix, resolve } from 'node:path';

import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import { createInstalledInventoryReader } from '@grasdouble/kitia-node-adapters/inventory';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { createReport, writeJson } from '../command-line/output.js';
import { standaloneKinds } from '../command-line/resources.js';
import { catalogUpdateStatus } from './freshness.js';

const checkOptions = { scope: 'value', target: 'value', kind: 'value', catalog: 'value', json: 'flag' };
const supportedScopes = new Set(['project', 'user']);

function selectedResources(resources, { kind, catalog }) {
  const normalizedCatalog = catalog?.toLocaleUpperCase();
  return resources.filter(
    (resource) =>
      (!kind || resource.kind === kind) &&
      (!normalizedCatalog || resource.catalog.toLocaleUpperCase() === normalizedCatalog),
  );
}

function reportStatus(resources, warnings) {
  return resources.some(({ status }) => status === 'attention') || warnings.length ? 'attention' : 'ok';
}

function catalogMatches(left, right) {
  return left?.toLocaleUpperCase() === right?.toLocaleUpperCase();
}

function appendIssue(resource, code, paths = resource.paths) {
  if (!resource.issues.some((issue) => issue.code === code)) resource.issues.push({ code, paths });
  resource.status = 'attention';
}

function normalizedRepositorySlug(value) {
  const match = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(value);
  return match ? `${match[1].toLowerCase()}/${match[2].toLowerCase()}` : null;
}

function safeGitHubUrl(url) {
  return (
    url.protocol === 'https:' &&
    url.hostname === 'github.com' &&
    !url.username &&
    !url.password &&
    !url.port &&
    !url.search &&
    !url.hash
  );
}

function normalizedGitHubUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!safeGitHubUrl(url)) return null;
  return normalizedRepositorySlug(url.pathname.slice(1));
}

function normalizedGitHubRepository(value) {
  if (typeof value !== 'string') return null;
  const candidate = value.trim();
  return normalizedRepositorySlug(candidate) ?? normalizedGitHubUrl(candidate);
}

function sameRepository(left, right) {
  const normalizedLeft = normalizedGitHubRepository(left);
  const normalizedRight = normalizedGitHubRepository(right);
  return normalizedLeft && normalizedRight ? normalizedLeft === normalizedRight : left === right;
}

function sameSourcePath(resource, match) {
  if (resource.kind === 'skill') return resource.sourcePath === match.path;
  const fullPath = match.entry ? posix.join(match.path, match.entry) : match.path;
  return resource.sourcePath === fullPath || resource.sourcePath === match.path;
}

function findCatalogResource(resource, snapshot) {
  return snapshot.resources.find(
    (entry) =>
      catalogMatches(entry.catalog, resource.catalog) && entry.kind === resource.kind && entry.id === resource.id,
  );
}

function catalogResourceUnavailable(resource, snapshot) {
  return snapshot.unavailable.some((entry) => catalogMatches(entry.catalog, resource.catalog));
}

function assessMissingCatalogResource(resource, snapshot) {
  appendIssue(
    resource,
    catalogResourceUnavailable(resource, snapshot) ? 'UPDATE_STATUS_UNKNOWN' : 'REMOVED_FROM_CATALOG',
  );
}

function assessCatalogProvenance(resource, match) {
  if (!sameRepository(resource.sourceRepository, match.sourceRepository) || !sameSourcePath(resource, match)) {
    appendIssue(resource, 'REMOVED_FROM_CATALOG');
    return;
  }
  const status = catalogUpdateStatus(resource, match);
  if (status === 'unknown') appendIssue(resource, 'UPDATE_STATUS_UNKNOWN');
  if (status === 'available') appendIssue(resource, 'UPDATE_AVAILABLE');
}

function checkCatalogResource(resource, snapshot) {
  if (!resource.managed) return;
  const match = findCatalogResource(resource, snapshot);
  if (!match) return assessMissingCatalogResource(resource, snapshot);
  if (match.status === 'deprecated') appendIssue(resource, 'DEPRECATED');
  // Standalone catalog entries carry no runtime requirement metadata, so this check cannot emit UNSUPPORTED_RUNTIME.
  assessCatalogProvenance(resource, match);
}

function catalogWarnings(unavailable, catalog) {
  return unavailable
    .filter((entry) => !catalog || catalogMatches(entry.catalog, catalog))
    .map(({ catalog: name, error }) => ({
      code: 'CATALOG_UNAVAILABLE',
      message: `Catalog ${name} is unavailable: ${error.message}`,
      catalog: name,
    }));
}

function assessCatalogSnapshot(resources, snapshot, catalog) {
  for (const resource of resources) checkCatalogResource(resource, snapshot);
  return { resources, warnings: catalogWarnings(snapshot.unavailable, catalog) };
}

async function checkCatalogs(resources, catalogIndex, catalog) {
  if (!catalogIndex) return { resources, warnings: [] };
  return assessCatalogSnapshot(resources, await catalogIndex.read(catalog), catalog);
}

async function resolveCatalogFilter(name, catalogDefinitions) {
  if (!name) return undefined;
  const definitions = await catalogDefinitions.list();
  const definition = definitions.find((entry) => catalogMatches(entry.name, name));
  if (!definition) throw invalidArgument(`Unknown catalog: ${name}`);
  return definition.name;
}

function terminalText(value) {
  return String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
}

function humanOutput(report, scope) {
  const lines = [`Check: ${report.status}`];
  for (const warning of report.warnings) lines.push(`Warning: ${terminalText(warning.message)}`);
  if (!report.resources.length) lines.push('No managed standalone installations found.');
  for (const resource of report.resources) {
    lines.push(
      `${scope} · ${terminalText(resource.kind)} · ${terminalText(resource.id)} · ${resource.status}${resource.paths.length ? ` · ${resource.paths.map(terminalText).join(', ')}` : ''}`,
    );
    for (const issue of resource.issues) {
      lines.push(`  ${issue.code}${issue.paths.length ? `: ${issue.paths.map(terminalText).join(', ')}` : ''}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function reportResource({
  catalog,
  kind,
  id,
  status,
  managed,
  paths,
  issues,
  sourceRepository,
  sourcePath,
  sourceRef,
}) {
  return {
    catalog,
    kind,
    id,
    status,
    managed,
    paths,
    issues,
    source_repository: sourceRepository,
    source_path: sourcePath,
    version: sourceRef?.slice(0, 7) ?? '-',
  };
}

function validateOptions(positionals, options) {
  if (positionals.length) throw invalidArgument(`Unexpected argument: ${positionals[0]}`);
  if (options.scope && !supportedScopes.has(options.scope)) {
    throw invalidArgument('--scope must be project or user');
  }
  if (options.kind && !standaloneKinds.has(options.kind)) {
    throw invalidArgument('--kind must be skill, agent, or instruction; plugin inventory is handled separately');
  }
  if (options.scope === 'user') validateUserSelection(options);
}

function validateUserSelection({ target, kind }) {
  if (target !== undefined) throw invalidArgument('--scope user cannot be combined with --target');
  if (kind === 'instruction') throw invalidArgument('Instructions are Project-only');
}

function dashboardResourceLines(resource) {
  const line = `  ${terminalText(resource.catalog)} · ${terminalText(resource.kind)} · ${terminalText(resource.id)} · ${resource.status}${resource.paths.length ? ` · ${resource.paths.map(terminalText).join(', ')}` : ''}`;
  const issues = resource.issues.map(
    (issue) => `    ${issue.code}${issue.paths.length ? `: ${issue.paths.map(terminalText).join(', ')}` : ''}`,
  );
  return [line, ...issues];
}

function dashboardScopeLines(scope, resources) {
  const scoped = resources.filter((resource) => resource.scope === scope);
  const lines = [`${scope.toUpperCase()} (${scoped.length})`];
  if (!scoped.length) lines.push('  No installed standalone artifacts.');
  return [...lines, ...scoped.flatMap(dashboardResourceLines)];
}

function dashboardOutput(resources, errors, warnings) {
  const lines = [
    'Installed resources',
    ...[...supportedScopes].flatMap((scope) => dashboardScopeLines(scope, resources)),
    ...warnings.map((warning) => `Warning: ${terminalText(warning.message)}`),
    ...errors.map((error) => `Error: ${terminalText(error.scope)} inventory: ${terminalText(error.message)}`),
  ];
  return `${lines.join('\n')}\n`;
}

async function readDashboardSnapshot(ctx) {
  try {
    return { snapshot: await ctx.catalogIndex.read() };
  } catch (error) {
    return { error };
  }
}

async function scanDashboardScope(scope, ctx, installedInventory) {
  const root = resolve(scope === 'project' ? ctx.cwd : ctx.home);
  try {
    const result = await scanInstalledInventory({ scope, root }, { installedInventory });
    return { resources: result.resources.map((resource) => ({ ...resource, scope })), errors: [] };
  } catch (error) {
    return { resources: [], errors: [{ scope, message: error.message }] };
  }
}

async function scanDashboardScopes(ctx, installedInventory) {
  const results = await Promise.all(
    [...supportedScopes].map((scope) => scanDashboardScope(scope, ctx, installedInventory)),
  );
  return {
    resources: results.flatMap((result) => result.resources),
    errors: results.flatMap((result) => result.errors),
  };
}

export async function runDashboardInventory(ctx) {
  const { snapshot, error } = await readDashboardSnapshot(ctx);
  if (error) {
    ctx.stdout.write(`Inventory unavailable: ${terminalText(error.message)}\n`);
    return 1;
  }
  const { resources, errors } = await scanDashboardScopes(ctx, createInstalledInventoryReader());
  const { warnings } = assessCatalogSnapshot(resources, snapshot);
  ctx.stdout.write(dashboardOutput(resources, errors, warnings));
  return errors.length || warnings.length ? 1 : 0;
}

const checkUsage =
  'Usage: kitia check [--scope <project|user>] [--target <dir>] [--kind <skill|agent|instruction>] [--catalog <name>] [--json]\n';

function printCheckHelp(args, stdout) {
  if (args.length !== 1 || !['--help', '-h'].includes(args[0])) return false;
  stdout.write(checkUsage);
  return true;
}

async function buildCheckReport(options, ctx) {
  const scope = options.scope ?? 'project';
  const catalog = await resolveCatalogFilter(options.catalog, ctx.catalogDefinitions);
  const root = resolve(scope === 'user' ? ctx.home : ctx.cwd, scope === 'project' ? (options.target ?? '.') : '.');
  const { resources } = await scanInstalledInventory(
    { scope, root },
    { installedInventory: createInstalledInventoryReader({ includeUnmanaged: false }) },
  );
  const filteredResources = selectedResources(resources, options);
  const { warnings } = await checkCatalogs(filteredResources, ctx.catalogIndex, catalog);
  const report = createReport('check', options.scope === undefined ? {} : { scope, target: root });
  report.resources = filteredResources.map(reportResource);
  report.warnings = warnings;
  report.status = reportStatus(report.resources, report.warnings);
  report.messages = report.resources.length ? [`Checked ${report.resources.length} standalone artifact(s).`] : [];
  return { report, scope, json: options.json };
}

function writeCheckResult({ report, scope, json }, stdout) {
  if (json) {
    writeJson(stdout, report);
    return report.status === 'attention' ? 2 : 0;
  }
  stdout.write(humanOutput(report, scope));
  return report.status === 'attention' ? 1 : 0;
}

export async function runCheckCommand(args, ctx) {
  if (printCheckHelp(args, ctx.stdout)) return 0;
  const { positionals, options } = parseOptions(args, checkOptions);
  validateOptions(positionals, options);
  return writeCheckResult(await buildCheckReport(options, ctx), ctx.stdout);
}
