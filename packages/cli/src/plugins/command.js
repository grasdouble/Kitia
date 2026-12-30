import { resolve } from 'node:path';

import {
  browseNativeMarketplaceOffers,
  discoverNativeMarketplaces,
  mutateNativePlugin,
  readNativePluginInventory,
  refreshNativeMarketplace,
  registerNativeMarketplace,
  removeNativeMarketplace,
  requireRemovableMarketplace,
  reviewCatalogRegistrations,
} from '@grasdouble/kitia-application/plugins';
import {
  githubMarketplaceRepository,
  groupNativeMarketplaces,
  marketplaceSourceId,
} from '@grasdouble/kitia-domain/plugins';
import { createNativeMarketplaceClients } from '@grasdouble/kitia-node-adapters/plugins';

import { invalidArgument, parseOptions } from '../command-line/options.js';
import { writeJson } from '../command-line/output.js';
import { findCatalogResource } from '../command-line/resources.js';
import { pluginHelp, wantsHelp } from './help.js';
import { runNativePluginLifecycleCommand } from './lifecycle.js';

const nativeClients = ['claude', 'copilot', 'omp'];
const pluginOperations = new Set(['install', 'update', 'uninstall', 'enable', 'disable']);
const marketplaceOperations = new Set(['add', 'update', 'remove']);
const pluginUsage = 'Usage: kitia plugin list [--client <claude|copilot|omp>] [--json]';
const lifecycleUsage =
  'Usage: kitia <install|update|uninstall|enable|disable> plugin <id> --client <claude|copilot|omp> [--scope <scope>]';
const marketplaceUsage = 'Usage: kitia plugin marketplace <list|browse|add|update|remove> ...';
const safeText = (value) =>
  String(value ?? '')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .trim();
const clientName = (client) => ({ claude: 'Claude Code', copilot: 'GitHub Copilot CLI', omp: 'Oh My Pi' })[client];
function githubRepositoryUrl(source) {
  const repository = githubMarketplaceRepository(source);
  return repository ? `https://github.com/${repository}` : source;
}

function checkClient(value) {
  if (!nativeClients.includes(value)) throw invalidArgument(`Unknown plugin client: ${value}`);
  return value;
}

function checkScope(value) {
  if (!['user', 'project', 'local', 'managed'].includes(value)) {
    throw invalidArgument('Plugin scope must be user, project, local, or managed.');
  }
  return value;
}

function requirePositionals(positionals, expected, usage) {
  if (positionals.length !== expected.length || expected.some((value, index) => positionals[index] !== value)) {
    throw invalidArgument(usage);
  }
}

function marketplaceReport(inventory, clients) {
  const unavailable = new Map(inventory.unavailable.map(({ client, error }) => [client, error]));
  return {
    marketplaces: inventory.registrations.map(({ registrationId, recognizedId, ...registration }) => registration),
    clients: clients.map((client) => ({
      client,
      issues: unavailable.has(client)
        ? [`Marketplaces unavailable: ${safeText(unavailable.get(client)?.message)}`]
        : [],
    })),
  };
}

async function discoveredCatalogMarketplaces(ctx) {
  const snapshot = await ctx.catalogIndex.read();
  const sources = [];
  for (const resource of snapshot.resources) {
    if (resource.kind !== 'plugin' || !resource.marketplace) continue;
    const recognizedId = marketplaceSourceId(resource.sourceRepository);
    if (recognizedId) {
      sources.push({ recognizedId, name: resource.marketplace, catalog: resource.catalog });
    }
  }
  return sources;
}

async function marketplaceGroups(ctx, inventory) {
  const discovered = await discoveredCatalogMarketplaces(ctx);
  return groupNativeMarketplaces({ registrations: inventory.registrations, discovered });
}

function parsePluginListArgs(args) {
  const parsed = parseOptions(args, { client: 'value', json: 'flag' });
  requirePositionals(parsed.positionals, ['list'], pluginUsage);
  return parsed.options;
}

function parsePluginCheckArgs(args) {
  const parsed = parseOptions(args, { kind: 'value', client: 'value', scope: 'value', target: 'value', json: 'flag' });
  requirePositionals(
    parsed.positionals,
    [],
    'Usage: kitia check --kind plugin [--client <client>] [--scope <scope>] [--json]',
  );
  if (parsed.options.kind !== 'plugin') throw invalidArgument('Native plugin checks require --kind plugin.');
  return parsed.options;
}

function inventoryContext(ctx, check, options) {
  const client = options.client === undefined ? undefined : checkClient(options.client);
  const scope = options.scope === undefined ? undefined : checkScope(options.scope);
  const cwd = check && options.target ? resolve(ctx.cwd, options.target) : ctx.cwd;
  return { client, scope, cwd };
}

async function runPluginInventory(args, ctx, { check = false } = {}) {
  const options = check ? parsePluginCheckArgs(args) : parsePluginListArgs(args);
  const { client, scope, cwd } = inventoryContext(ctx, check, options);
  const marketplaceClients = createNativeMarketplaceClients({ cwd, env: ctx.env });
  const report = await readNativePluginInventory(marketplaceClients, client);
  report.marketplaces = report.marketplaces.map(({ registrationId, ...registration }) => registration);
  if (scope) report.plugins = report.plugins.filter((plugin) => plugin.scope === scope);
  if (options.json) writeJson(ctx.stdout, report);
  else writePluginInventory(ctx, report);
  return report.clients.some(({ issues }) => issues.length) ? 2 : 0;
}

function pluginInventoryLine(plugin) {
  const enabled = plugin.enabled === undefined ? 'Enabled state unknown' : plugin.enabled ? 'Enabled' : 'Disabled';
  const extras = [plugin.version, plugin.status].filter(Boolean).map(safeText);
  return `${clientName(plugin.client)} · ${safeText(plugin.id)} · ${safeText(plugin.scope ?? 'No selectable scope')} · ${enabled}${extras.length ? ` · ${extras.join(' · ')}` : ''}\n`;
}

function writeClientIssues(ctx, clients) {
  for (const { client, issues } of clients) {
    for (const issue of issues) ctx.stdout.write(`${client}: ${safeText(issue)}\n`);
  }
}

function writePluginInventory(ctx, report) {
  for (const plugin of report.plugins) ctx.stdout.write(pluginInventoryLine(plugin));
  writeClientIssues(ctx, report.clients);
  if (!report.plugins.length && !report.clients.some(({ issues }) => issues.length)) {
    ctx.stdout.write('No installed marketplace plugins found.\n');
  }
}

async function runMarketplaceList(options, ctx) {
  const clients = options.client ? [checkClient(options.client)] : nativeClients;
  if (options['include-discovered'] && options.client) {
    throw invalidArgument('--include-discovered cannot be combined with --client.');
  }
  const marketplaceClients = createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env });
  const inventory = await discoverNativeMarketplaces(clients, { marketplaceClients });
  const report = marketplaceReport(inventory, clients);
  if (options['include-discovered']) report.groups = await marketplaceGroups(ctx, inventory);
  if (options.json) writeJson(ctx.stdout, report);
  else writeMarketplaceList(ctx, report);
  return report.clients.some(({ issues }) => issues.length) ? 2 : 0;
}

function writeMarketplaceRegistrations(ctx, marketplaces) {
  for (const market of marketplaces) {
    ctx.stdout.write(`${clientName(market.client)} · ${safeText(market.name)} · ${safeText(market.source)}\n`);
  }
}

function writeMarketplaceGroups(ctx, groups = []) {
  for (const group of groups) {
    const registered = [...new Set(group.registrations.map(({ client }) => clientName(client)))];
    const catalogs = group.catalogOrigins.length ? ` · Detected in: ${group.catalogOrigins.join(', ')}` : '';
    ctx.stdout.write(`${safeText(group.name)} · ${registered.join(', ') || 'Not registered'}${catalogs}\n`);
  }
}

function hasMarketplaceRows(report) {
  return (
    report.marketplaces.length > 0 ||
    report.clients.some(({ issues }) => issues.length > 0) ||
    Boolean(report.groups?.length)
  );
}

function writeMarketplaceList(ctx, report) {
  writeMarketplaceRegistrations(ctx, report.marketplaces);
  writeClientIssues(ctx, report.clients);
  writeMarketplaceGroups(ctx, report.groups);
  if (!hasMarketplaceRows(report)) ctx.stdout.write('No native marketplaces found.\n');
}

function writeMarketplaceOffers(ctx, plugins, json) {
  if (json) {
    writeJson(ctx.stdout, plugins);
    return;
  }
  if (!plugins.length) {
    ctx.stdout.write('No plugins reported by this marketplace.\n');
    return;
  }
  for (const plugin of plugins) {
    const details = [plugin.version, plugin.description].filter(Boolean).map(safeText);
    ctx.stdout.write(`${safeText(plugin.id)}${details.length ? ` · ${details.join(' · ')}` : ''}\n`);
  }
}

async function runMarketplaceBrowse(positionals, options, ctx) {
  if (positionals.length !== 1 || options.client === undefined) throw invalidArgument(marketplaceUsage);
  const client = checkClient(options.client);
  const marketplaceClients = createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env });
  const offers = await browseNativeMarketplaceOffers(client, positionals[0], { marketplaceClients });
  writeMarketplaceOffers(
    ctx,
    offers.map(({ plugin }) => plugin),
    options.json,
  );
  return 0;
}

function appendConfirmationFields(lines, fields) {
  for (const [label, value] of fields) {
    if (value) lines.push(`${label}: ${safeText(value)}`);
  }
}

function appendNativeScope(lines, prompt) {
  if (!prompt.client) return;
  lines.push(`Client: ${clientName(prompt.client)}`);
  lines.push(`Scope: ${prompt.scope ? safeText(prompt.scope) : 'No selectable scope for this action'}`);
}

function appendConfirmationExtras(lines, prompt) {
  if (prompt.clients) lines.push(`Clients: ${prompt.clients.map(clientName).join(', ')}`);
  if (prompt.components) lines.push(`Components: ${prompt.components.map(safeText).join(', ') || 'Unknown'}`);
  if (prompt.approval) {
    lines.push(`Exact native command: ${safeText(prompt.approval.command)}`);
    lines.push(`Native command digest: ${safeText(prompt.approval.digest)}`);
  }
}

function addConfirmationFields(lines, prompt) {
  appendConfirmationFields(lines, [
    ['Source', prompt.source],
    ['Provenance', prompt.provenance],
    ['Notice', prompt.notice],
  ]);
  appendNativeScope(lines, prompt);
  appendConfirmationExtras(lines, prompt);
}

function addCatalogConfirmation(lines, selections) {
  for (const { resource, targets } of selections) {
    lines.push(`Catalog: ${safeText(resource.catalog)} · ${safeText(resource.id)}`);
    lines.push(`Provenance: ${safeText(resource.sourceRepository)} · ${safeText(resource.sourceRef)}`);
    lines.push(`Components: ${resource.components?.map(safeText).join(', ') || 'Unknown'}`);
    for (const target of targets) lines.push(`Client: ${clientName(target.client)} · Scope: ${target.scope}`);
  }
}

function confirmationQuestion(prompt) {
  if (typeof prompt === 'string') return prompt;
  const lines = [`${prompt.operation}: ${safeText(prompt.id ?? prompt.name ?? prompt.target ?? '')}`];
  addConfirmationFields(lines, prompt);
  if (prompt.selections) addCatalogConfirmation(lines, prompt.selections);
  lines.push('Review only; not a security audit. Plugins can run code with your permissions.');
  return `${lines.join('\n')}\nApply this action?`;
}

async function confirm(ctx, prompt) {
  if (typeof ctx.confirm !== 'function')
    throw new Error('Plugin changes require a terminal for explicit confirmation. No plugin state was changed.');
  return ctx.confirm(confirmationQuestion(prompt));
}

function readMarketplaceRegistrationRequest(positionals, options) {
  if (positionals.length !== 1 || !options.client?.length) throw invalidArgument(marketplaceUsage);
  const clients = options.client.map(checkClient);
  if (new Set(clients).size !== clients.length)
    throw invalidArgument('Choose distinct native clients for this marketplace registration.');
  return { source: positionals[0], clients };
}

function writeRegistrationResults(ctx, source, outcomes) {
  for (const outcome of outcomes) {
    if (outcome.ok) ctx.stdout.write(`Marketplace registered for ${clientName(outcome.client)}: ${safeText(source)}\n`);
    else
      ctx.stderr.write(
        `${clientName(outcome.client)} marketplace registration failed: ${safeText(outcome.error?.message)}\n`,
      );
  }
}

async function addNativeMarketplace(positionals, options, ctx, marketplaceClients) {
  const { source, clients } = readMarketplaceRegistrationRequest(positionals, options);
  if (!(await confirm(ctx, { operation: 'marketplace-add', source, clients }))) return 0;
  const outcomes = await registerNativeMarketplace(source, clients, { marketplaceClients });
  writeRegistrationResults(ctx, source, outcomes);
  return outcomes.every(({ ok }) => ok) ? 0 : 1;
}

const marketplaceRemovalNotices = {
  claude: 'Removing a Claude marketplace may uninstall its plugins and delete their saved data.',
  copilot: 'Copilot can refuse to remove a marketplace while plugins from it are installed.',
  omp: 'Oh My Pi keeps the plugins installed from it.',
};

async function changeNativeMarketplace(action, positionals, options, ctx, marketplaceClients) {
  if (positionals.length !== 1 || !options.client) throw invalidArgument(marketplaceUsage);
  const client = checkClient(options.client);
  const name = positionals[0];
  if (action === 'remove') await requireRemovableMarketplace(client, name, { marketplaceClients });
  const notice = action === 'remove' ? marketplaceRemovalNotices[client] : undefined;
  if (!(await confirm(ctx, { operation: `marketplace-${action}`, client, name, notice }))) return 0;
  if (action === 'update') await refreshNativeMarketplace(client, name, { marketplaceClients });
  else await removeNativeMarketplace(client, name, { marketplaceClients });
  ctx.stdout.write(
    `Marketplace ${action === 'update' ? 'refreshed' : 'removed'} for ${clientName(client)}: ${safeText(name)}\n`,
  );
  return 0;
}

async function runMarketplaceMutation(action, positionals, options, ctx) {
  const marketplaceClients = createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env });
  if (action === 'add') return addNativeMarketplace(positionals, options, ctx, marketplaceClients);
  return changeNativeMarketplace(action, positionals, options, ctx, marketplaceClients);
}

async function runMarketplaceArgv(args, ctx) {
  const [action, ...rest] = args;
  if (action === 'list') {
    const { positionals, options } = parseOptions(rest, {
      client: 'value',
      'include-discovered': 'flag',
      json: 'flag',
    });
    requirePositionals(positionals, [], marketplaceUsage);
    return runMarketplaceList(options, ctx);
  }
  if (action === 'browse') {
    const { positionals, options } = parseOptions(rest, { client: 'value', json: 'flag' });
    return runMarketplaceBrowse(positionals, options, ctx);
  }
  if (marketplaceOperations.has(action)) {
    const { positionals, options } = parseOptions(rest, { client: action === 'add' ? 'repeat' : 'value' });
    return runMarketplaceMutation(action, positionals, options, ctx);
  }
  throw invalidArgument(marketplaceUsage);
}

const installScopes = { claude: ['user', 'project', 'local'], copilot: ['user', 'project'], omp: ['user', 'project'] };

function supportedPluginScopes(client, operation, installedPlugin, claudeSyncedToggle) {
  if (operation === 'install') return installScopes[client];
  if (isClientWideAction(client, operation, claudeSyncedToggle)) return [];
  if (installedPlugin?.scope) return [installedPlugin.scope];
  return client === 'claude' ? [...installScopes.claude, 'managed'] : installScopes[client];
}

function isClaudeSyncedToggle(client, operation, installedPlugin) {
  return client === 'claude' && installedPlugin?.marketplace === 'synced' && ['enable', 'disable'].includes(operation);
}

function isClientWideAction(client, operation, claudeSyncedToggle) {
  return (client === 'copilot' && operation !== 'install') || claudeSyncedToggle;
}

function validateRequestedScope(client, operation, scope, installedPlugin) {
  const claudeSyncedToggle = isClaudeSyncedToggle(client, operation, installedPlugin);
  const supported = supportedPluginScopes(client, operation, installedPlugin, claudeSyncedToggle);
  if (scope !== undefined && !supported.includes(scope)) {
    throw invalidArgument(`${clientName(client)} ${operation} does not support scope '${scope}'.`);
  }
  if (isClientWideAction(client, operation, claudeSyncedToggle)) return undefined;
  return scope ?? unselectedScope(client, supported);
}

// The user scope of Copilot is its only global one. The other clients install elsewhere for each scope.
function unselectedScope(client, supported) {
  if (client === 'copilot') return 'user';
  throw invalidArgument(`Select a native scope: ${supported.join(', ')}.`);
}

function findInstalledPlugin(installed, id, operation, scope) {
  const matches = installed.filter(
    (plugin) =>
      plugin.id === id &&
      plugin.operations.includes(operation) &&
      (plugin.marketplace || (plugin.client === 'copilot' && ['enable', 'disable'].includes(operation))),
  );
  const selected = scope === undefined ? matches : matches.filter((plugin) => plugin.scope === scope);
  if (selected.length === 0) throw new Error(`Plugin ${id} is not available for ${operation}.`);
  if (selected.length !== 1) {
    const scopes = selected.map((plugin) => plugin.scope).filter(Boolean);
    throw invalidArgument(`Select a native scope: ${scopes.join(', ')}.`);
  }
  return selected[0];
}

async function findMarketplaceOffer(client, id, marketplaceClients) {
  if (typeof id !== 'string' || !id.includes('@')) throw invalidArgument('Select a qualified marketplace plugin ID.');
  const separator = id.lastIndexOf('@');
  const marketName = id.slice(separator + 1);
  const offers = await browseNativeMarketplaceOffers(client, marketName, { marketplaceClients });
  const matches = offers.filter(({ plugin }) => plugin.id === id);
  if (matches.length !== 1) throw new Error(`Marketplace plugin ${id} is not available for ${clientName(client)}.`);
  return matches[0];
}

function pluginChangeNotice(client, operation, scope) {
  if (operation === 'uninstall' && client === 'claude') return 'Native uninstall can delete saved plugin data.';
  if (operation === 'install' && client === 'copilot' && scope === 'project')
    return 'Declares the plugin and its marketplace in .github/copilot/settings.json. Copilot will resolve the plugin when you open this project.';
  return undefined;
}

async function runNativePluginMutation(operation, id, client, scopeOption, ctx, marketplaceClients) {
  let plugin;
  let sourceRepository;
  if (operation === 'install') {
    validateRequestedScope(client, operation, scopeOption);
    const offer = await findMarketplaceOffer(client, id, marketplaceClients);
    plugin = offer.plugin;
    sourceRepository = githubRepositoryUrl(offer.market.source);
  } else {
    const available = await marketplaceClients[client].listPlugins();
    plugin = findInstalledPlugin(available, id, operation, scopeOption);
  }
  const scope = validateRequestedScope(client, operation, scopeOption, plugin);
  const clientWide =
    client === 'claude' && plugin.marketplace === 'synced' && ['enable', 'disable'].includes(operation);
  const confirmDetails = {
    provenance: plugin.provenance ?? plugin.marketplace ?? 'Unknown (not reported by client)',
    components: plugin.components ?? ['Unknown'],
    notice: pluginChangeNotice(client, operation, scope),
  };
  await mutateNativePlugin(
    { operation, id: plugin.id, client, scope, clientWide, sourceRepository },
    { marketplaceClients, confirm: (prompt) => confirm(ctx, { ...prompt, ...confirmDetails }) },
  ).then((result) => {
    if (!result?.cancelled) ctx.stdout.write(`Plugin ${operation} succeeded: ${safeText(plugin.id)}\n`);
  });
  return 0;
}

// Refuses before any consent. The offers of a marketplace can be read only once it is registered.
async function verifyCatalogMarketplace(selections, marketplaceClients) {
  const { required, refused } = await reviewCatalogRegistrations(selections, { marketplaceClients });
  if (refused.length) throw refused[0].error;
  const [{ resource, targets }] = selections;
  const [{ client, scope }] = targets;
  if (required.length || (client === 'copilot' && scope === 'project')) return;
  const offers = await browseNativeMarketplaceOffers(client, resource.marketplace, { marketplaceClients });
  if (!offers.some(({ plugin }) => plugin.id === resource.id)) {
    throw new Error(`Catalog plugin ${resource.id} is not currently available from its registered marketplace.`);
  }
}

async function runCatalogInstall(id, client, catalog, scopeOption, ctx, marketplaceClients) {
  if (!catalog) throw invalidArgument('Catalog plugin installation requires --catalog.');
  const resource = await findCatalogResource(ctx.catalogIndex, { kind: 'plugin', id, catalog, client });
  const scope = validateRequestedScope(client, 'install', scopeOption);
  const selections = [
    {
      resource,
      review: { resource, ref: resource.sourceRef },
      targets: [{ client, scope }],
    },
  ];
  await verifyCatalogMarketplace(selections, marketplaceClients);
  const result = await runNativePluginLifecycleCommand(
    { operation: 'install', selections },
    { marketplaceClients, confirm: (prompt) => confirm(ctx, prompt) },
  );
  if (result?.cancelled) return 0;
  for (const { registeredMarketplace } of result.filter((outcome) => outcome.registeredMarketplace))
    ctx.stdout.write(`Marketplace registered for ${clientName(client)}: ${safeText(registeredMarketplace)}\n`);
  if (result.some(({ cancelled }) => cancelled)) return 0;
  const failures = result.filter(({ ok }) => !ok);
  for (const failure of failures)
    ctx.stderr.write(`${clientName(failure.client)} plugin install failed: ${safeText(failure.error?.message)}\n`);
  if (failures.length) return 1;
  ctx.stdout.write(`Plugin install succeeded: ${safeText(resource.id)}\n`);
  return 0;
}

function parseLifecycleRequest(args) {
  const { positionals, options } = parseOptions(args, { catalog: 'value', client: 'value', scope: 'value' });
  if (positionals.length !== 2 || positionals[0] !== 'plugin') throw invalidArgument(lifecycleUsage);
  return {
    id: positionals[1],
    catalog: options.catalog,
    client: checkClient(options.client),
    scope: options.scope === undefined ? undefined : checkScope(options.scope),
  };
}

function validateLifecycleRequest(command, { catalog }) {
  if (command === 'install' && !catalog) throw invalidArgument('Install plugin requires --catalog.');
  if (command !== 'install' && catalog)
    throw invalidArgument('--catalog is supported only when installing a catalog plugin.');
}

async function runLifecycleArgv(command, args, ctx) {
  const request = parseLifecycleRequest(args);
  validateLifecycleRequest(command, request);
  const marketplaceClients = createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env });
  if (command === 'install') {
    return runCatalogInstall(request.id, request.client, request.catalog, request.scope, ctx, marketplaceClients);
  }
  const operation = command === 'uninstall' ? 'uninstall' : command;
  return runNativePluginMutation(operation, request.id, request.client, request.scope, ctx, marketplaceClients);
}

async function runPluginAction(action, args, ctx) {
  const { positionals, options } = parseOptions(args, { client: 'value', scope: 'value' });
  if (positionals.length !== 1) throw invalidArgument(marketplaceUsage);
  const client = checkClient(options.client);
  const scope = options.scope === undefined ? undefined : checkScope(options.scope);
  const marketplaceClients = createNativeMarketplaceClients({ cwd: ctx.cwd, env: ctx.env });
  return runNativePluginMutation(action, positionals[0], client, scope, ctx, marketplaceClients);
}

async function runPluginCommand(args, ctx) {
  const [action, ...rest] = args;
  if (action === 'list') {
    return runPluginInventory(args, ctx);
  }
  if (action === 'marketplace') return runMarketplaceArgv(rest, ctx);
  if (pluginOperations.has(action)) return runPluginAction(action, rest, ctx);
  if (action === 'contribute')
    throw invalidArgument('Plugin contribution is handled by the contribution command host.');
  throw invalidArgument(pluginUsage);
}

export async function runPluginArgv(command, args, ctx) {
  if (wantsHelp(args)) {
    ctx.stdout.write(pluginHelp);
    return 0;
  }
  if (command === 'plugin') return runPluginCommand(args, ctx);
  if (command === 'check') return runPluginInventory(args, ctx, { check: true });
  if (pluginOperations.has(command)) return runLifecycleArgv(command, args, ctx);
  throw invalidArgument(`Unsupported plugin command: ${command}`);
}
