import { resolve } from 'node:path';

import { assessCatalogSnapshot } from '@grasdouble/kitia-application/catalogs';
import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import { createInstalledInventoryReader } from '@grasdouble/kitia-node-adapters/inventory';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { createReport, writeJson } from '../command-line/output.js';
import { standaloneKinds } from '../command-line/resources.js';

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
