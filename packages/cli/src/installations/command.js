import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

import { catalogUpdateStatus } from '@grasdouble/kitia-application/catalogs';
import {
  inferDestinations,
  installedLockResource,
  standaloneDestinations,
} from '@grasdouble/kitia-application/installations';
import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import { unavailableCatalogCode } from '@grasdouble/kitia-domain/catalogs';
import { validateInstallationTarget } from '@grasdouble/kitia-domain/installations';
import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { createInstalledInventoryReader, resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { createReport, errorDiagnostic, writeJson } from '../command-line/output.js';
import { failure, findCatalogResource, standaloneKinds } from '../command-line/resources.js';
import { auditLines } from '../source-inspection/audit.js';
import { terminalLine } from '../source-inspection/installed.js';

const optionSpec = {
  scope: 'value',
  target: 'value',
  catalog: 'value',
  ref: 'value',
  audit: 'flag',
  'dry-run': 'flag',
  json: 'flag',
  'non-interactive': 'flag',
  force: 'flag',
  'available-skills': 'flag',
  destination: 'repeat',
};

const usage = `Usage:
  kitia install <skill|agent|instruction> <id> [--catalog <name>] [--scope <project|user>] [--target <dir>] [--ref <sha>] [--audit] [--destination <name> ...] [--force] [--non-interactive]
  --non-interactive applies a reviewed install without prompting; replacing a tracked copy still requires confirmation.
  kitia update [<skill|agent|instruction> <id>] [--catalog <name>] [--scope <project|user>] [--target <dir>] [--ref <sha>] [--force]
  kitia update --available-skills [--scope <project|user>]
  --force is not supported with --available-skills.
  kitia uninstall <skill|agent|instruction> <id> [--catalog <name>] [--scope <project|user>] [--target <dir>] [--force]
  --force also lets install replace a different file in its destinations.
  Add --dry-run to print the plan and change nothing, and --json for a machine-readable one.`;

function lifecycleError(report, error) {
  report.status = 'error';
  report.errors.push(errorDiagnostic(error));
}

function validateOutputOptions(options) {
  if (options.scope && !['project', 'user'].includes(options.scope)) {
    throw invalidArgument(`Unsupported scope: ${options.scope}`);
  }
  if (options.target && options.scope === 'user')
    throw invalidArgument('--scope user cannot be combined with --target');
  if (options.json && !options['dry-run']) throw invalidArgument('--json is supported with --dry-run only');
}

const operationOptionRules = [
  ['audit', new Set(['install']), '--audit is supported only for install'],
  ['non-interactive', new Set(['install']), '--non-interactive is supported only for standalone install'],
  ['ref', new Set(['install', 'update']), '--ref is supported only for install and update'],
  ['available-skills', new Set(['update']), '--available-skills is supported only for update'],
];

function validateOperationOption(command, options, [name, allowed, message]) {
  if (options[name] && !allowed.has(command)) throw invalidArgument(message);
}

function validateOperationOptions(command, options) {
  for (const rule of operationOptionRules) validateOperationOption(command, options, rule);
}

function hasBulkSelectorConflict(positionals, options) {
  return positionals.length > 0 || Boolean(options.catalog || options.ref || options.force);
}

function validateBulkOptions(positionals, options) {
  if (options['available-skills'] && hasBulkSelectorConflict(positionals, options)) {
    throw invalidArgument('--available-skills cannot be combined with resource selectors, --ref, or --force');
  }
}

function requiresTargetSelector(command, options) {
  return command !== 'update' || Boolean(options.catalog || options.ref);
}

function validSelectorCount(count, required) {
  return count <= 2 && (!required || count > 0);
}

function validatePositionals(command, positionals, options) {
  const required = requiresTargetSelector(command, options);
  if (!validSelectorCount(positionals.length, required)) {
    throw invalidArgument(
      required ? 'Expected a standalone resource id' : 'Expected at most one standalone resource selector',
    );
  }
  if (positionals.length === 2 && !standaloneKinds.has(positionals[0])) {
    throw invalidArgument(`Unsupported standalone resource kind: ${positionals[0]}`);
  }
}

function validateArguments(command, positionals, options) {
  if (!['install', 'update', 'uninstall'].includes(command))
    throw invalidArgument(`Unsupported lifecycle command: ${command}`);
  validateOutputOptions(options);
  validateOperationOptions(command, options);
  validateBulkOptions(positionals, options);
  validatePositionals(command, positionals, options);
}

function targetRoot(options, ctx) {
  if (options.target) return resolve(ctx.cwd, options.target);
  return resolveInventoryRoot(options.scope ?? 'project', { cwd: ctx.cwd, home: ctx.home });
}

function reportIdentity(resource) {
  return { kind: resource.kind, id: resource.id, catalog: resource.catalog };
}

function reportWarnings(report, unavailable = []) {
  for (const { catalog, error } of unavailable) {
    report.warnings.push({
      code: unavailableCatalogCode(error),
      message: `Catalog ${catalog} is unavailable: ${error.message}`,
    });
  }
  if (report.warnings.length) report.status = 'attention';
}

function forceConflicts(review) {
  if (!review.request?.force) return [];
  const owned = review.previous?.files ?? {};
  return Object.entries(review.expected ?? {}).flatMap(([path, current]) => {
    if (current === null || review.identical?.includes(path)) return [];
    if (!owned[path]) return review.replacements?.[path] ? [{ path, current, modeChanged: false }] : [];
    return trackedChange(path, current, owned[path], review.expectedExecutable?.[path]);
  });
}

function trackedChange(path, current, { sha256, executable }, currentExecutable) {
  const modeChanged = ![executable, currentExecutable].includes(undefined) && executable !== currentExecutable;
  return current !== sha256 || modeChanged ? [{ path, baseline: sha256, current, modeChanged }] : [];
}

function addForceWarnings(report, review) {
  const conflicts = forceConflicts(review);
  for (const conflict of conflicts) {
    const current = conflict.current ?? 'missing';
    const baseline = conflict.baseline ?? 'missing';
    report.warnings.push({
      code: 'LOCAL_MODIFICATIONS',
      message: `${conflict.path} differs from its owned baseline (${baseline} -> ${current})${conflict.modeChanged ? ' and executable mode changed' : ''}`,
    });
  }
  if (conflicts.length) report.status = 'attention';
}

function isResourceEntryPath(resource, path) {
  return resource.kind === 'skill' ? path.endsWith('/SKILL.md') : true;
}

function isForgottenEntry(review, resource, path) {
  return review.operation === 'uninstall' && review.expected?.[path] === null && isResourceEntryPath(resource, path);
}

function addUninstallPathAction(report, identity, resource, review, path, forgotEntry) {
  if (isForgottenEntry(review, resource, path)) {
    if (!forgotEntry) report.actions.push({ action: 'forget', path: null, resource: identity });
    return true;
  }
  if (review.expected?.[path] !== null) report.actions.push({ action: 'remove', path, resource: identity });
  return forgotEntry;
}

function addUninstallActions(report, identity, resource, review) {
  let forgotEntry = false;
  for (const path of review.paths) {
    forgotEntry = addUninstallPathAction(report, identity, resource, review, path, forgotEntry);
  }
}

function addPlannedActions(report, identity, resource, review) {
  if (review.operation === 'uninstall') {
    addUninstallActions(report, identity, resource, review);
    return;
  }
  const replacements = new Set(Object.keys(review.replacements ?? {}));
  const isInstalled = (path) => review.operation === 'install' && !review.modified.includes(path);
  for (const path of replacements)
    report.actions.push({ action: isInstalled(path) ? 'install' : 'overwrite', path, resource: identity });
  for (const path of review.paths.filter((path) => !replacements.has(path))) {
    report.actions.push({ action: 'remove', path, resource: identity });
  }
}

const licenseWarnings = {
  proprietary: (id) => `Warning: ${id} is marked Proprietary; confirm you are authorized before installing.`,
  'not-declared': (id) => `Warning: ${id} has no declared license; verify usage rights before installing.`,
};

function licenseWarning({ operation, resource: { id, licenseStatus = '' } }) {
  return operation === 'install' ? licenseWarnings[licenseStatus.toLowerCase()]?.(id) : undefined;
}

function auditBlock({ findings = [] }) {
  const reason = findings.length
    ? `Audit found ${findings.length} finding(s); installation blocked. Inspect the reported files and lines before installing.`
    : 'Audit coverage is incomplete; installation blocked because not all resource text was analyzed.';
  return failure(reason, 'AUDIT_BLOCKED');
}

function addReviewPlan(report, entry) {
  const { resource, review, unchanged } = entry;
  const warning = licenseWarning(entry);
  if (warning) report.warnings.push({ code: 'WARNING', message: warning });
  const identity = reportIdentity(resource);
  report.resources.push({ ...identity, status: unchanged ? 'current' : 'planned' });
  report.messages.push(...keptLines(review));
  addForceWarnings(report, review);
  if (review.auditBlocked) {
    report.messages.push(...auditLines(review.audit));
    return;
  }
  if (unchanged) {
    report.actions.push({ action: 'unchanged', path: null, resource: identity });
    return;
  }
  addPlannedActions(report, identity, resource, review);
}

function catalogMatches(left, right) {
  return left?.toLocaleLowerCase() === right?.toLocaleLowerCase();
}

function findInstalled(resources, { kind, id, catalog }) {
  const matches = resources.filter(
    (resource) =>
      resource.managed &&
      (!kind || resource.kind === kind) &&
      (resource.id === id || resource.name === id) &&
      (!catalog || catalogMatches(resource.catalog, catalog)),
  );
  if (matches.length === 0) throw failure(`Resource is not installed: ${id}`, 'RESOURCE_NOT_FOUND');
  if (matches.length > 1) throw failure(`Ambiguous installed resource: ${id}; specify --catalog`, 'AMBIGUOUS_RESOURCE');
  return matches[0];
}

async function selectedRef(resource, source, requestedRef) {
  if (!requestedRef) return undefined;
  if (!/^(?:https:\/\/github\.com\/)?[\w.-]+\/[\w.-]+(?:\.git)?\/?$/i.test(resource.sourceRepository ?? '')) {
    throw invalidArgument('--ref is supported only for GitHub source resources');
  }
  if (!/^[\da-f]{7,40}$/i.test(requestedRef)) {
    throw invalidArgument('--ref must be a hexadecimal commit SHA or prefix of at least 7 characters');
  }
  if (requestedRef.length === 40) return requestedRef.toLowerCase();
  const revisions = await source.listStandalone(resource, 500);
  const matches = revisions.filter(({ sha }) => sha.toLowerCase().startsWith(requestedRef.toLowerCase()));
  if (!matches.length) throw failure(`Unknown revision: ${requestedRef}`, 'RESOURCE_NOT_FOUND');
  if (matches.length > 1) throw failure(`Ambiguous revision: ${requestedRef}`, 'AMBIGUOUS_RESOURCE');
  return matches[0].sha;
}

function appendAuditPrompt(lines, audit) {
  if (!audit) return;
  lines.push(`  Audit coverage: ${audit.complete ? 'complete' : 'incomplete'}`);
  lines.push(...auditLines(audit).map((line) => terminalLine(`  ${line}`)));
}

function appendReviewPaths(lines, resource, review) {
  for (const path of review.paths) {
    const description = isForgottenEntry(review, resource, path) ? `Forget missing entry point: ${path}` : path;
    lines.push(`  ${terminalLine(description)}`);
  }
}

// Files that an earlier version recorded with the skill.
function keptLines({ kept = [] }) {
  return kept.map((path) => `Keep ${path} (not known to come from the catalog)`);
}

function appendForceReview(lines, review) {
  for (const conflict of forceConflicts(review)) {
    const baseline = conflict.baseline ?? 'missing';
    const current = conflict.current ?? 'missing';
    const mode = conflict.modeChanged ? ' (executable mode changed)' : '';
    lines.push(terminalLine(`  Force change ${conflict.path}: ${baseline} -> ${current}${mode}`));
  }
  if (review.request.force)
    lines.push('  Force review: captured current bytes; any post-review change will still block the operation.');
}

function appendReviewEntry(lines, entry) {
  const { operation, resource, review } = entry;
  const revision = review.sourceRef ? ` at ${review.sourceRef}` : '';
  lines.push(terminalLine(`${operation} ${resource.kind} ${resource.id} (${resource.catalog})${revision}:`));
  appendReviewPaths(lines, resource, review);
  lines.push(...keptLines(review).map((line) => terminalLine(`  ${line}`)));
  appendForceReview(lines, review);
  appendAuditPrompt(lines, review.audit);
}

function reviewPrompt(command, root, entries) {
  const lines = [terminalLine(`Review ${command} in ${root}:`)];
  for (const entry of entries) appendReviewEntry(lines, entry);
  return lines.join('\n');
}

function reviewSignature(review) {
  return JSON.stringify({
    operation: review.operation,
    sourceRef: review.sourceRef,
    sourceTree: review.sourceTree,
    checkedTree: review.checkedTree,
    previous: review.previous,
    paths: review.paths,
    expected: review.expected,
    expectedExecutable: review.expectedExecutable,
    replacements: review.replacements,
    audit: review.audit,
    auditBlocked: review.auditBlocked,
  });
}

async function refreshReviewedEntry(entry) {
  const review = entry.review;
  const refreshed = await entry.installations.review({
    ...review.request,
    operation: review.operation,
  });
  if (reviewSignature(refreshed) !== reviewSignature(review)) {
    throw new Error('Standalone resource changed since review; review it again before applying.');
  }
  return refreshed;
}

async function applyReviewedEntry(entry, index) {
  const review = index === 0 ? entry.review : await refreshReviewedEntry(entry);
  const result = await entry.installations.applyReview(review);
  return { resource: entry.resource, result };
}

async function applyReviewedEntries(entries) {
  const changed = [];
  for (let index = 0; index < entries.length; index += 1) {
    changed.push(await applyReviewedEntry(entries[index], index));
  }
  return changed;
}

function displayResults(command, entries, stdout) {
  if (entries.cancelled) {
    stdout.write('Cancelled.\n');
    return;
  }
  const changed = entries.flatMap(({ resource, result }) => {
    const paths = result.installed ?? result.updated ?? result.removed ?? [];
    return paths.map((path) => terminalLine(`${resource.id}: ${path}`));
  });
  stdout.write(`${command}: ${changed.length ? changed.join(', ') : 'no files changed'}\n`);
}

function failureResult(command, args, ctx, error) {
  if (!args.includes('--json')) throw error;
  const scopeIndex = args.indexOf('--scope');
  const scope = scopeIndex >= 0 ? args[scopeIndex + 1] : undefined;
  const targetIndex = args.indexOf('--target');
  let target;
  if (scope === 'project') target = resolve(ctx.cwd, targetIndex >= 0 ? args[targetIndex + 1] : '.');
  if (scope === 'user' && targetIndex < 0) target = ctx.home;
  const report = createReport(command, {
    dryRun: args.includes('--dry-run'),
    ...(target === undefined ? {} : { scope, target }),
  });
  lifecycleError(report, error);
  writeJson(ctx.stdout, report);
  return 1;
}

// Only what Kitia manages: a file of the user that cannot be read must not prevent the changes of the others.
async function readInstalled(scope, root) {
  const installedInventory = createInstalledInventoryReader({ includeUnmanaged: false });
  return scanInstalledInventory({ scope, root }, { installedInventory });
}

function trackedResourceForRef(resource, options, inventory) {
  if (!options.ref) return null;
  return (
    inventory.resources.find(
      (entry) =>
        entry.managed &&
        entry.kind === resource.kind &&
        entry.id === resource.id &&
        catalogMatches(entry.catalog, resource.catalog),
    ) ?? null
  );
}

async function validateUnambiguousTrackedScope(installed, scope, root, ctx) {
  if (!installed) return;
  const otherRoot = scope === 'user' ? ctx.cwd : ctx.home;
  const [selected, other] = await Promise.all([realpath(root), realpath(otherRoot)]);
  if (selected === other) {
    throw failure(
      'Cannot replace a tracked resource because Project and User roots resolve to the same directory.',
      'AMBIGUOUS_RESOURCE',
    );
  }
}

function validateReplacementDestinations(installed, options) {
  if (!installed || !options.destination?.length) return;
  const existing = new Set(inferDestinations(installed));
  const requested = new Set(options.destination);
  if (existing.size !== requested.size || [...existing].some((destination) => !requested.has(destination))) {
    throw invalidArgument(
      'install --ref must replace exactly the tracked destinations; omit --destination to select them all',
    );
  }
}

function installationDestinations(resource, installed, options, scope) {
  const supported = standaloneDestinations[resource.kind];
  const requested = options.destination ? [...new Set(options.destination)] : supported.slice(0, 1);
  const unsupported = requested.find((destination) => !supported.includes(destination));
  if (unsupported !== undefined) {
    throw invalidArgument(`Destination '${unsupported}' does not support ${resource.kind}s in ${scope} scope`);
  }
  return installed ? inferDestinations(installed) : requested;
}

function resourceSelector([kind, id], catalog) {
  return id === undefined ? { id: kind, catalog } : { kind, id, catalog };
}

async function selectInstallResource(positionals, options, ctx, inventory, scope, root) {
  const resource = await findCatalogResource(ctx.catalogIndex, resourceSelector(positionals, options.catalog));
  if (scope === 'user' && resource.kind === 'instruction') {
    throw invalidArgument('--scope user only supports skills and agents; instructions are Project-only');
  }
  const installed = trackedResourceForRef(resource, options, inventory);
  await validateUnambiguousTrackedScope(installed, scope, root, ctx);
  validateReplacementDestinations(installed, options);
  return [
    {
      resource: { ...resource, destinations: installationDestinations(resource, installed, options, scope) },
      installed,
      operation: installed && options.ref ? 'update' : 'install',
    },
  ];
}

function normalizedGitHubRepository(repository) {
  if (typeof repository !== 'string') return null;
  const match = repository.match(/^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return match ? `${match[1]}/${match[2]}`.toLocaleLowerCase() : null;
}

function sameRepository(left, right) {
  const normalizedLeft = normalizedGitHubRepository(left);
  const normalizedRight = normalizedGitHubRepository(right);
  return normalizedLeft && normalizedRight ? normalizedLeft === normalizedRight : left === right;
}

function catalogSkillUpdateAvailable(installed, snapshot) {
  if (installed.issues?.length) return false;
  const resource = snapshot.resources.find(
    (entry) => catalogMatches(entry.catalog, installed.catalog) && entry.kind === 'skill' && entry.id === installed.id,
  );
  if (!resource || !sameRepository(installed.sourceRepository, resource.sourceRepository)) return false;
  return installed.sourcePath === resource.path && catalogUpdateStatus(installed, resource) === 'available';
}

function wantsBulkUpdate(resource, availableOnly, snapshot) {
  if (!resource.managed || !standaloneKinds.has(resource.kind)) return false;
  if (!availableOnly) return true;
  return resource.kind === 'skill' && catalogSkillUpdateAvailable(resource, snapshot);
}

function addMissedWarning(report, error) {
  report.warnings.push({
    code: error.code === 'RESOURCE_NOT_FOUND' ? 'CATALOG_RESOURCE_MISSING' : error.code,
    message: error.message,
  });
  report.status = 'attention';
}

function isBulkCatalogMiss(error) {
  return error.code === 'RESOURCE_NOT_FOUND' || error.code === unavailableCatalogCode(error);
}

// The catalog entry of an installed resource. It can be gone, with its catalog or alone.
function catalogEntryOf({ kind, id, catalog }, ctx) {
  return findCatalogResource(ctx.catalogIndex, { kind, id, catalog }).catch((error) => {
    if (error.code !== 'RESOURCE_NOT_FOUND') throw error;
    throw failure(`Removed from catalog: ${catalog} ${kind} ${id}. Use uninstall to remove it explicitly.`, error.code);
  });
}

async function updateEntry(command, installed, ctx) {
  const resource = await catalogEntryOf(installed, ctx);
  return { resource: { ...resource, destinations: inferDestinations(installed) }, installed, operation: command };
}

function missedEntry(error) {
  if (!isBulkCatalogMiss(error)) throw error;
  return { missed: error };
}

function selectBulkResources(command, options, ctx, inventory, snapshot) {
  const selected = inventory.resources.filter((resource) =>
    wantsBulkUpdate(resource, options['available-skills'], snapshot),
  );
  return Promise.all(selected.map((installed) => updateEntry(command, installed, ctx).catch(missedEntry)));
}

async function selectInstalledResource(command, positionals, options, ctx, inventory) {
  const installed = findInstalled(inventory.resources, resourceSelector(positionals, options.catalog));
  if (command === 'uninstall') return [{ resource: installedLockResource(installed), installed, operation: command }];
  return [await updateEntry(command, installed, ctx)];
}

async function selectionFor(command, positionals, options, ctx, inventory, snapshot, scope, root) {
  if (command === 'install') return selectInstallResource(positionals, options, ctx, inventory, scope, root);
  if (options['available-skills'] || !positionals.length) {
    return selectBulkResources(command, options, ctx, inventory, snapshot);
  }
  return selectInstalledResource(command, positionals, options, ctx, inventory);
}

// A copy at the wanted revision still needs an update to restore a missing file or to repair an older lock.
function isUpToDate(installed, { sourceRef, sourceTree, previous, paths, expected }) {
  if (installed?.sourceRef !== sourceRef || paths.some((path) => expected[path] === null)) return false;
  const entries = paths.filter((path) => /^[^/]+\/skills\/[^/]+\/SKILL\.md$/.test(path));
  // The copies can come from different revisions: an older Kitia only kept the tree of each.
  return entries.every(
    (entry) =>
      previous.verified_skill_copies?.includes(entry) &&
      (!sourceTree || previous.installed_skill_trees?.[entry] === sourceTree),
  );
}

async function reviewResource(operation, resource, installed, options, root, scope, ctx) {
  validateInstallationTarget({ kind: resource.kind, scope });
  const source = ctx.sourceFor(resource);
  const revision = options.ref ? await selectedRef(resource, source, options.ref) : undefined;
  const installations = createStandaloneInstallations({ source });
  const review = await installations.review({
    operation,
    root,
    resource,
    scope,
    audit: Boolean(options.audit),
    force: Boolean(options.force),
    ...(revision ? { ref: revision } : {}),
  });
  const unchanged = operation === 'update' && !options.force && isUpToDate(installed, review);
  return { operation, resource, review, installations, unchanged };
}

// Uninstall reads the installed inventory, which can name catalogs that are no longer registered.
function requireRegisteredCatalog(command, catalog, { resources, unavailable, empty }) {
  if (!catalog || command === 'uninstall') return;
  const registered = [...resources, ...unavailable].map((entry) => entry.catalog).concat(empty);
  if (!registered.some((name) => catalogMatches(name, catalog))) throw invalidArgument(`Unknown catalog: ${catalog}`);
}

async function prepareReviews(command, positionals, options, ctx, root, scope, report) {
  const inventory = command === 'install' && !options.ref ? { resources: [] } : await readInstalled(scope, root);
  const snapshot = await ctx.catalogIndex.read();
  requireRegisteredCatalog(command, options.catalog, snapshot);
  reportWarnings(report, snapshot.unavailable);
  const selection = await selectionFor(command, positionals, options, ctx, inventory, snapshot, scope, root);
  const missed = selection.flatMap((entry) => entry.missed ?? []);
  for (const error of missed) addMissedWarning(report, error);
  const resources = selection.filter((entry) => !entry.missed);
  if (command === 'update' && positionals.length === 0 && resources.length === 0) {
    report.messages.push('No managed standalone resources need updating.');
  }
  const reviewed = [];
  for (const { resource, installed, operation } of resources) {
    const entry = await reviewResource(operation, resource, installed, options, root, scope, ctx);
    reviewed.push(entry);
    addReviewPlan(report, entry);
  }
  return { reviewed, missed };
}

function confirmLifecycle(command, root, options, entries, ctx) {
  if (!options['non-interactive']) return ctx.confirm(reviewPrompt(command, root, entries));
  if (entries.some(({ operation }) => operation !== 'install')) {
    throw new Error(
      'Replacing a tracked copy needs confirmation. Omit --non-interactive and rerun in an interactive terminal.',
    );
  }
  return true;
}

function assertAuditsPass(reviewed, options, ctx) {
  const blocked = reviewed.filter(({ review }) => review.auditBlocked);
  if (!blocked.length) return;
  // A report has them in its messages.
  if (!options.json)
    for (const line of blocked.flatMap(({ review }) => auditLines(review.audit)))
      ctx.stderr.write(`${terminalLine(line)}\n`);
  throw auditBlock(blocked[0].review.audit);
}

function plannedLines({ operation, resource, review, unchanged }) {
  const { catalog, kind, id } = resource;
  if (unchanged) return [];
  if (operation === 'uninstall') return removalLines(resource, review);
  const replaced = Object.keys(review.replacements);
  const removed = review.paths.filter((path) => !replaced.includes(path));
  return [
    `Would ${operation} ${catalog} catalog ${kind}: ${id} at ${review.sourceRef} (${replaced.join(', ')})`,
    ...removed.map((path) => `Would remove: ${path}`),
  ];
}

function removalLines({ catalog, kind, id }, { paths, expected }) {
  const removed = paths.filter((path) => expected[path] !== null);
  return removed.length ? removed.map((path) => `Would remove: ${path}`) : [`Would forget: ${catalog} ${kind} ${id}`];
}

function printPlan(command, reviewed, stdout) {
  const lines = reviewed.flatMap((entry) => [...plannedLines(entry), ...keptLines(entry.review)]);
  for (const { path } of reviewed.flatMap(({ review }) => forceConflicts(review)))
    lines.push(`Would replace local changes: ${path}`);
  if (!lines.length) lines.push(`No source resource ${command}s available.`);
  for (const line of lines) stdout.write(`${terminalLine(line)}\n`);
}

async function changeResources(command, root, options, reviewed, ctx) {
  const actionable = reviewed.filter(({ unchanged }) => !unchanged);
  if (!actionable.length) return [];
  if (!(await confirmLifecycle(command, root, options, actionable, ctx))) return { cancelled: true };
  return applyReviewedEntries(actionable);
}

const warningLines = (reviewed) => reviewed.map(licenseWarning).filter(Boolean);

async function completeLifecycle(command, root, options, { reviewed, missed }, report, ctx) {
  if (!options.json) for (const line of warningLines(reviewed)) ctx.stderr.write(`${terminalLine(line)}\n`);
  assertAuditsPass(reviewed, options, ctx);
  if (options.json) {
    writeJson(ctx.stdout, report);
    return 0;
  }
  if (options['dry-run']) printPlan(command, reviewed, ctx.stdout);
  else displayResults(command, await changeResources(command, root, options, reviewed, ctx), ctx.stdout);
  // The other resources are updated all the same.
  for (const error of missed) ctx.stderr.write(`${terminalLine(error.message)}\n`);
  return missed.length ? 1 : 0;
}

function handleExecutionError(options, report, ctx, error) {
  if (!options.json) throw error;
  lifecycleError(report, error);
  writeJson(ctx.stdout, report);
  return 1;
}

async function executeLifecycle(command, args, options, positionals, ctx) {
  const scope = options.scope ?? 'project';
  const root = targetRoot(options, ctx);
  const report = createReport(command, {
    dryRun: Boolean(options['dry-run']),
    ...(options.scope ? { scope, target: root } : {}),
  });
  try {
    const reviewed = await prepareReviews(command, positionals, options, ctx, root, scope, report);
    return await completeLifecycle(command, root, options, reviewed, report, ctx);
  } catch (error) {
    return handleExecutionError(options, report, ctx, error);
  }
}

export async function runStandaloneLifecycleCommand(command, args, ctx) {
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    ctx.stdout.write(`${usage}\n`);
    return 0;
  }
  try {
    const { positionals, options } = parseOptions(args, optionSpec);
    validateArguments(command, positionals, options);
    return await executeLifecycle(command, args, options, positionals, ctx);
  } catch (error) {
    return failureResult(command, args, ctx, error);
  }
}
