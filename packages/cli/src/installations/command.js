import { realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

import { scanInstalledInventory } from '@grasdouble/kitia-application/inventory';
import { validateInstallationTarget } from '@grasdouble/kitia-domain/installations';
import { createStandaloneInstallations } from '@grasdouble/kitia-node-adapters/installations';
import { createInstalledInventoryReader, resolveInventoryRoot } from '@grasdouble/kitia-node-adapters/inventory';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { createReport, writeJson } from '../command-line/output.js';
import { findCatalogResource, standaloneKinds } from '../command-line/resources.js';
import { catalogUpdateStatus } from '../inventory/freshness.js';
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

const defaultDestinations = { skill: ['standard'], agent: ['copilot'], instruction: ['copilot'] };
const supportedDestinations = {
  skill: new Set(['standard', 'copilot', 'claude', 'mistral']),
  agent: new Set(['copilot', 'claude']),
  instruction: new Set(['copilot', 'claude']),
};
const usage = `Usage:
  kitia install <skill|agent|instruction> <id> [--catalog <name>] [--scope <project|user>] [--target <dir>] [--ref <sha>] [--audit] [--destination <name> ...] [--non-interactive]
  --non-interactive applies a reviewed install without prompting; replacing a tracked copy still requires confirmation.
  kitia update [<skill|agent|instruction> <id>] [--catalog <name>] [--scope <project|user>] [--target <dir>] [--ref <sha>] [--force]
  kitia update --available-skills [--scope <project|user>]
  --force is not supported with --available-skills.
  kitia uninstall <skill|agent|instruction> <id> [--catalog <name>] [--scope <project|user>] [--target <dir>] [--force]
  Add --dry-run --json to produce a non-interactive plan.`;

function lifecycleError(report, error) {
  report.status = 'error';
  report.errors.push({ code: error.code ?? 'LIFECYCLE_FAILED', message: error.message });
}

function validateOutputOptions(options) {
  if (options.scope && !['project', 'user'].includes(options.scope)) {
    throw invalidArgument(`Unsupported scope: ${options.scope}`);
  }
  if (options.target && options.scope === 'user')
    throw invalidArgument('--target cannot be combined with --scope user');
  if (Boolean(options.json) !== Boolean(options['dry-run'])) {
    throw invalidArgument('--dry-run and --json must be used together for lifecycle previews');
  }
}

const operationOptionRules = [
  ['audit', new Set(['install']), '--audit is supported only for install'],
  ['non-interactive', new Set(['install']), '--non-interactive is supported only for standalone install'],
  ['ref', new Set(['install', 'update']), '--ref is supported only for install and update'],
  ['force', new Set(['update', 'uninstall']), '--force is supported only for update and uninstall'],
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

function validateDestinationOptions(command, options) {
  if (options.destination?.length && command !== 'install') {
    throw invalidArgument('--destination is supported only for install');
  }
  if (options.destination && new Set(options.destination).size !== options.destination.length) {
    throw invalidArgument('--destination values must be unique');
  }
}

function requiresTargetSelector(command, options) {
  return command !== 'update' || Boolean(options.catalog || options.ref);
}

function validSelectorCount(count, required) {
  return required ? count === 2 : count === 0 || count === 2;
}

function validatePositionals(command, positionals, options) {
  const required = requiresTargetSelector(command, options);
  if (!validSelectorCount(positionals.length, required)) {
    throw invalidArgument(
      required ? 'Expected a standalone resource kind and id' : 'Expected either no resource selector or a kind and id',
    );
  }
  if (positionals.length && !standaloneKinds.has(positionals[0])) {
    throw invalidArgument(`Unsupported standalone resource kind: ${positionals[0]}`);
  }
}

function validateArguments(command, positionals, options) {
  if (!['install', 'update', 'uninstall'].includes(command))
    throw invalidArgument(`Unsupported lifecycle command: ${command}`);
  validateOutputOptions(options);
  validateOperationOptions(command, options);
  validateBulkOptions(positionals, options);
  validateDestinationOptions(command, options);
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
      code: 'CATALOG_UNAVAILABLE',
      message: `Catalog ${catalog} is unavailable: ${error.message}`,
    });
  }
  if (report.warnings.length) report.status = 'attention';
}

function forceConflicts(review) {
  if (!review.request?.force) return [];
  const owned = review.previous?.files ?? {};
  return Object.entries(review.expected ?? {}).flatMap(([path, current]) => {
    const baseline = owned[path];
    if (!baseline) return [];
    const contentChanged = current !== baseline.sha256;
    const modeChanged =
      baseline.executable !== undefined &&
      review.expectedExecutable?.[path] !== undefined &&
      review.expectedExecutable[path] !== baseline.executable;
    return contentChanged || modeChanged ? [{ path, baseline: baseline.sha256, current, modeChanged }] : [];
  });
}

function addForceWarnings(report, review) {
  for (const conflict of forceConflicts(review)) {
    const current = conflict.current ?? 'missing';
    const baseline = conflict.baseline ?? 'missing';
    report.warnings.push({
      code: 'LOCAL_MODIFICATIONS',
      message: `${conflict.path} differs from its owned baseline (${baseline} -> ${current})${conflict.modeChanged ? ' and executable mode changed' : ''}`,
    });
  }
  if (report.warnings.length) report.status = 'attention';
}

function isResourceEntryPath(resource, path) {
  return resource.kind === 'skill' ? path.endsWith('/SKILL.md') : true;
}

function isForgottenEntry(review, resource, path) {
  return review.expected?.[path] === null && isResourceEntryPath(resource, path);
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
  const action = review.operation === 'install' ? 'install' : 'overwrite';
  for (const path of replacements) report.actions.push({ action, path, resource: identity });
  for (const path of review.paths.filter((path) => !replacements.has(path))) {
    report.actions.push({ action: 'remove', path, resource: identity });
  }
}

function addReviewPlan(report, resource, review, unchanged = false) {
  const identity = reportIdentity(resource);
  report.resources.push({ ...identity, status: unchanged ? 'current' : 'planned' });
  addForceWarnings(report, review);
  if (review.auditBlocked) {
    report.status = 'attention';
    report.warnings.push({
      code: 'AUDIT_BLOCKED',
      message: 'Standalone resource audit findings or incomplete coverage block installation.',
    });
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
      resource.kind === kind &&
      (resource.id === id || resource.name === id) &&
      (!catalog || catalogMatches(resource.catalog, catalog)),
  );
  if (matches.length === 0)
    throw Object.assign(new Error(`Resource is not installed: ${id}`), { code: 'RESOURCE_NOT_INSTALLED' });
  if (matches.length > 1)
    throw Object.assign(new Error(`Ambiguous installed resource: ${id}; specify --catalog`), {
      code: 'AMBIGUOUS_RESOURCE',
    });
  return matches[0];
}

function inferDestinations(installed) {
  const { kind, id } = installed;
  const roots = {
    skill: [
      { path: `.agents/skills/${id}/`, destination: 'standard' },
      { path: `.github/skills/${id}/`, destination: 'copilot' },
      { path: `.copilot/skills/${id}/`, destination: 'copilot' },
      { path: `.claude/skills/${id}/`, destination: 'claude' },
      { path: `.vibe/skills/${id}/`, destination: 'mistral' },
    ],
    agent: [
      { path: `.github/agents/${id}.agent.md`, destination: 'copilot', exact: true },
      { path: `.copilot/agents/${id}.agent.md`, destination: 'copilot', exact: true },
      { path: `.claude/agents/${id}.md`, destination: 'claude', exact: true },
      { path: `.agents/agents/${id}/`, destination: 'legacy' },
    ],
    instruction: [
      { path: `.github/instructions/${id}.instructions.md`, destination: 'copilot', exact: true },
      { path: `.claude/rules/${id}.md`, destination: 'claude', exact: true },
      { path: `.agents/instructions/${id}/`, destination: 'legacy' },
    ],
  }[kind];
  const destinations = new Set();
  for (const path of installed.paths ?? []) {
    const match = roots.find((root) => (root.exact ? path === root.path : path.startsWith(root.path)));
    if (!match) throw new Error(`Unsupported managed destination: ${path}`);
    destinations.add(match.destination);
  }
  if (!destinations.size) throw new Error(`Installed resource has no destination paths: ${id}`);
  return [...destinations];
}

function lockResource(installed) {
  return {
    catalog: installed.catalog,
    kind: installed.kind,
    id: installed.id,
    sourceRepository: installed.sourceRepository,
    sourceRef: installed.sourceRef,
    path: installed.sourcePath,
  };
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
  if (!matches.length) throw invalidArgument(`Unknown revision: ${requestedRef}`);
  if (matches.length > 1) throw invalidArgument(`Ambiguous revision: ${requestedRef}`);
  return matches[0].sha;
}

function appendAuditPrompt(lines, audit) {
  if (!audit) return;
  lines.push(`  Audit coverage: ${audit.complete ? 'complete' : 'incomplete'}`);
  for (const finding of audit.findings ?? []) {
    lines.push(terminalLine(`  Finding ${finding.code}${finding.path ? ` (${finding.path})` : ''}`));
  }
}

function appendReviewPaths(lines, resource, review) {
  for (const path of review.paths) {
    const description = isForgottenEntry(review, resource, path) ? `Forget missing entry point: ${path}` : path;
    lines.push(`  ${terminalLine(description)}`);
  }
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
  lines.push(
    terminalLine(`${operation} ${resource.kind} ${resource.id} (${resource.catalog}) at ${review.sourceRef}:`),
  );
  appendReviewPaths(lines, resource, review);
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

async function readInstalled(scope, root) {
  return scanInstalledInventory({ scope, root }, { installedInventory: createInstalledInventoryReader() });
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
    throw invalidArgument(
      'Cannot replace a tracked resource because Project and User roots resolve to the same directory.',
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

function installationDestinations(resource, installed, options) {
  if (options.destination?.some((destination) => !supportedDestinations[resource.kind].has(destination))) {
    throw invalidArgument(`Unsupported ${resource.kind} installation destination.`);
  }
  return installed ? inferDestinations(installed) : (options.destination ?? defaultDestinations[resource.kind]);
}

async function selectInstallResource(positionals, options, ctx, inventory, scope, root) {
  const resource = await findCatalogResource(ctx.catalogIndex, {
    kind: positionals[0],
    id: positionals[1],
    catalog: options.catalog,
  });
  const installed = trackedResourceForRef(resource, options, inventory);
  await validateUnambiguousTrackedScope(installed, scope, root, ctx);
  validateReplacementDestinations(installed, options);
  return [
    {
      resource: { ...resource, destinations: installationDestinations(resource, installed, options) },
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

function addBulkSelectionWarning(report, error) {
  report.warnings.push({
    code: error.code === 'CATALOG_UNAVAILABLE' ? 'CATALOG_UNAVAILABLE' : 'CATALOG_RESOURCE_MISSING',
    message: error.message,
  });
  report.status = 'attention';
}

function isBulkCatalogMiss(error) {
  return error.code === 'RESOURCE_NOT_FOUND' || error.code === 'CATALOG_UNAVAILABLE';
}

async function selectBulkResource(command, installed, ctx, report) {
  try {
    const resource = await findCatalogResource(ctx.catalogIndex, {
      kind: installed.kind,
      id: installed.id,
      catalog: installed.catalog,
    });
    return { resource: { ...resource, destinations: inferDestinations(installed) }, installed, operation: command };
  } catch (error) {
    return handleBulkCatalogMiss(error, report);
  }
}

function handleBulkCatalogMiss(error, report) {
  if (!isBulkCatalogMiss(error)) throw error;
  addBulkSelectionWarning(report, error);
  return null;
}

async function selectBulkResources(command, options, ctx, inventory, snapshot, report) {
  const selected = inventory.resources.filter((resource) =>
    wantsBulkUpdate(resource, options['available-skills'], snapshot),
  );
  const entries = [];
  for (const installed of selected) {
    const entry = await selectBulkResource(command, installed, ctx, report);
    if (entry) entries.push(entry);
  }
  return entries;
}

async function selectInstalledResource(command, positionals, options, ctx, inventory) {
  const installed = findInstalled(inventory.resources, {
    kind: positionals[0],
    id: positionals[1],
    catalog: options.catalog,
  });
  if (command === 'uninstall') return [{ resource: lockResource(installed), installed, operation: command }];
  const resource = await findCatalogResource(ctx.catalogIndex, {
    kind: installed.kind,
    id: installed.id,
    catalog: installed.catalog,
  });
  return [{ resource: { ...resource, destinations: inferDestinations(installed) }, installed, operation: command }];
}

async function selectionFor(command, positionals, options, ctx, inventory, snapshot, report, scope, root) {
  if (command === 'install') return selectInstallResource(positionals, options, ctx, inventory, scope, root);
  if (options['available-skills'] || !positionals.length) {
    return selectBulkResources(command, options, ctx, inventory, snapshot, report);
  }
  return selectInstalledResource(command, positionals, options, ctx, inventory);
}

async function reviewResource(operation, resource, installed, options, root, scope, ctx) {
  validateInstallationTarget({ kind: resource.kind, scope });
  const source = operation === 'uninstall' ? undefined : ctx.sourceFor(resource);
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
  const unchanged = operation === 'update' && !options.force && installed?.sourceRef === review.sourceRef;
  return { operation, resource, review, installations, unchanged };
}

async function prepareReviews(command, positionals, options, ctx, root, scope, report) {
  const inventory = command === 'install' && !options.ref ? { resources: [] } : await readInstalled(scope, root);
  const snapshot = await ctx.catalogIndex.read();
  reportWarnings(report, snapshot.unavailable);
  const resources = await selectionFor(command, positionals, options, ctx, inventory, snapshot, report, scope, root);
  if (command === 'update' && positionals.length === 0 && resources.length === 0) {
    report.messages.push('No managed standalone resources need updating.');
  }
  const reviewed = [];
  for (const { resource, installed, operation } of resources) {
    const entry = await reviewResource(operation, resource, installed, options, root, scope, ctx);
    reviewed.push(entry);
    addReviewPlan(report, resource, entry.review, entry.unchanged);
  }
  return reviewed;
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

async function completeLifecycle(command, root, options, reviewed, report, ctx) {
  if (options['dry-run']) {
    writeJson(ctx.stdout, report);
    return 0;
  }
  if (reviewed.some(({ review }) => review.auditBlocked)) {
    throw new Error('Standalone resource audit blocks this installation.');
  }
  const actionable = reviewed.filter(({ unchanged }) => !unchanged);
  if (!actionable.length) {
    displayResults(command, [], ctx.stdout);
    return 0;
  }
  if (!(await confirmLifecycle(command, root, options, actionable, ctx))) {
    displayResults(command, { cancelled: true }, ctx.stdout);
    return 0;
  }
  const changed = await applyReviewedEntries(actionable);
  displayResults(command, changed, ctx.stdout);
  return 0;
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
