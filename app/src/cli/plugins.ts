import { createInterface } from 'node:readline/promises';

import { readCatalogMarketplaces, readCatalogPlugins } from '../application/catalog-plugins.js';
import { prepareMarketplaceRegistration } from '../application/marketplace-registration.js';
import { readPluginContributionRequest } from '../application/plugin-contribution.js';
import { inspectCatalogPlugin, listCatalogPluginRevisions } from '../application/plugin-preview.js';
import { createPluginManager, type AppliedPlugin, type PreparedPlugin } from '../application/plugins.js';
import {
  isPluginClient,
  pluginClients,
  pluginOperations,
  pluginReviewLines,
  type PluginClient,
  type PluginOperation,
  type PluginScope,
} from '../core/plugins/model.js';
import { CatalogError } from '../core/resources/model.js';
import { contributionReviewLines, safeContributionTerminalText } from '../presentation/contribution-format.js';
import { formatAuditLines } from '../presentation/inspection-format.js';
import {
  groupMarketplaces,
  marketplaceRegistrationResultLine,
  marketplaceRegistrationReviewLines,
} from '../presentation/marketplaces.js';

const usage = `Usage:
  kitia plugin list [--client <claude|copilot|omp>] [--json]
  kitia plugin marketplace list [--client <client> | --include-discovered] [--json]
  kitia plugin marketplace browse <name> --client <client> [--json]
  kitia plugin marketplace add <source> --client <client> [--client <client> ...]
  kitia plugin marketplace update <name> --client <client>
  kitia plugin marketplace remove <name> --client <client>
  kitia plugin <install|update|enable|disable|uninstall> <plugin> --client <client> [--scope <scope>]
  kitia plugin contribute add <source-dir> --client <client> --marketplace <name> --destination <repo-path> [--preview-only]
  kitia plugin contribute update <source-dir> --client <client> --marketplace <name> --plugin <name> [--preview-only]
Mutations require interactive confirmation. Claude and Oh My Pi use their native scopes where supported.`;

async function contributePlugin(args: string[]) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage);
    return 0;
  }
  const [action, source, ...rest] = args;
  const targetOption = action === 'add' ? '--destination' : '--plugin';
  const options = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i];
    if (options.has(key)) throw new CatalogError(usage, 'INVALID_ARGUMENT');
    if (key === '--preview-only') options.set(key, 'true');
    else if (['--client', '--marketplace', targetOption].includes(key) && rest[i + 1] && !rest[i + 1].startsWith('-'))
      options.set(key, rest[++i]);
    else throw new CatalogError(usage, 'INVALID_ARGUMENT');
  }
  const request = readPluginContributionRequest({
    action,
    source,
    client: options.get('--client'),
    marketplace: options.get('--marketplace'),
    [action === 'add' ? 'destination' : 'plugin']: options.get(targetOption),
  });
  const previewOnly = options.has('--preview-only');
  if (!previewOnly && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    throw new CatalogError(
      'Submitting a contribution requires an interactive TTY; use --preview-only to review without submitting.',
    );
  }
  const { review, submit } = await createPluginManager(process.cwd()).prepareContribution(request);
  for (const line of contributionReviewLines(review)) console.log(line);
  console.log(`Suggested PR title: ${review.title}\nSuggested PR body:\n${review.body}`);
  if (previewOnly) return 0;
  if (review.blocked.length)
    throw new CatalogError('Remove potential secrets from the editable package and review again.');
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const title = (await prompt.question('PR title (Enter keeps suggested text): ')) || review.title;
    const body = (await prompt.question('PR body (Enter keeps suggested text): ')) || review.body;
    console.log(
      `Proposed title: ${safeContributionTerminalText(title)}\nProposed body:\n${safeContributionTerminalText(body)}`,
    );
    if ((await prompt.question('Submit this pull request? [y/N] ')).trim().toLowerCase() !== 'y') {
      console.log('Contribution not submitted.');
      return 0;
    }
    console.log(`Contribution submitted: ${await submit(title, body)}`);
    return 0;
  } finally {
    prompt.close();
  }
}

function requirePluginTerminal() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new CatalogError(
      'Plugin changes require a terminal for explicit confirmation. No plugin state was changed.',
      'PLUGIN_CONFIRMATION_REQUIRED',
    );
  }
}

async function confirmPluginAction(prepared: PreparedPlugin) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    let current = prepared;
    while (true) {
      console.log(pluginReviewLines(current.review).join('\n'));
      if (!/^y(?:es)?$/i.test((await prompt.question('Apply this action? [y/N] ')).trim())) return 0;
      let outcome: AppliedPlugin = await current.apply();
      while (outcome.retry && outcome.result.approval) {
        console.error(outcome.result.message);
        console.log(outcome.result.approval.command);
        if (!/^y(?:es)?$/i.test((await prompt.question('Accept this exact native command? [y/N] ')).trim())) return 1;
        outcome = await outcome.retry();
      }
      (outcome.result.ok ? console.log : console.error)(outcome.result.message);
      if (!outcome.result.ok) return 1;
      if (!outcome.next) return 0;
      console.log('The marketplace is registered. Plugin installation is a separate action.');
      current = outcome.next;
    }
  } finally {
    prompt.close();
  }
}

export async function runCatalogPluginPreviewCommand(args: string[], mode: 'preview' | 'versions') {
  const [id, ...rest] = args;
  const usage = `Usage: kitia ${mode} plugin <id> --catalog <catalog> [--path <package-path>]${mode === 'versions' ? ' [--json]' : ' [--version <version> | --ref <sha>] [--audit]'}`;
  if (rest.length === 0 && (id === '--help' || id === '-h')) {
    console.log(usage);
    return 0;
  }
  if (!id || id.startsWith('--')) throw new CatalogError(usage, 'INVALID_ARGUMENT');
  const values = new Map<string, string>();
  let outputFlag = false;
  const booleanFlag = mode === 'versions' ? '--json' : '--audit';
  const options = ['--catalog', '--path', '--client', ...(mode === 'preview' ? ['--version', '--ref'] : [])];
  for (let index = 0; index < rest.length; index += 1) {
    const key = rest[index];
    if (key === booleanFlag) {
      if (outputFlag) throw new CatalogError(usage, 'INVALID_ARGUMENT');
      outputFlag = true;
      continue;
    }
    if (!options.includes(key) || values.has(key)) throw new CatalogError(usage, 'INVALID_ARGUMENT');
    const value = rest[++index];
    if (!value || value.startsWith('--')) throw new CatalogError(`${key} requires a value`, 'INVALID_ARGUMENT');
    values.set(key, value);
  }
  const catalog = values.get('--catalog');
  const client = values.get('--client');
  if (!catalog || (client !== undefined && !isPluginClient(client))) throw new CatalogError(usage, 'INVALID_ARGUMENT');

  const safe = safeContributionTerminalText;
  const selector = { catalog, client, id, sourcePath: values.get('--path') };
  if (mode === 'versions') {
    const history = await listCatalogPluginRevisions(selector);
    if (outputFlag) console.log(JSON.stringify(history, null, 2));
    else
      for (const { prefix, date, subject, versions } of history) {
        console.log(
          `${prefix}  ${date.slice(0, 10)}  ${versions.join(', ') || 'Version not declared'}  ${safe(subject)}`,
        );
      }
    return 0;
  }
  const inspection = await inspectCatalogPlugin(
    { ...selector, revision: values.get('--ref'), version: values.get('--version') },
    outputFlag,
  );
  console.log(`Catalog plugin: ${safe(inspection.origin)} · ${safe(catalog)} · ${safe(id)}`);
  console.log(`Root: ${safe(inspection.root)}`);
  if (inspection.treeEntries.length) {
    console.log('Files:');
    for (const entry of inspection.treeEntries)
      console.log(`  ${entry.type === 'directory' ? '[dir] ' : ''}${safe(entry.path)}`);
  }
  for (const file of inspection.files) {
    console.log(`\n--- ${safe(file.path)} ---`);
    console.log(safe(file.content));
  }
  if (inspection.audit) for (const line of formatAuditLines(inspection.audit)) console.log(safe(line));
  return 0;
}

export async function runCatalogPluginCommand(args: string[]) {
  const [operation, marker, requested, ...rest] = args;
  const usage = [
    'Usage:',
    '  kitia install plugin <name|name@marketplace> --catalog <catalog> --client <client> [--scope <scope>]',
    '  kitia <update|uninstall|enable|disable> plugin <name@marketplace> --client <client> [--scope <scope>]',
    'Clients: claude, copilot, omp. For Copilot install, project declares repository activation; user installs globally.',
  ].join('\n');
  if (requested === '--help' || requested === '-h') {
    console.log(usage);
    return 0;
  }
  if (!['install', 'update', 'uninstall', 'enable', 'disable'].includes(operation) || marker !== 'plugin' || !requested)
    throw new CatalogError(usage, 'INVALID_ARGUMENT');
  const values = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 1) {
    const key = rest[index];
    if (key === '--json' || key === '--force' || key === '--dry-run')
      throw new CatalogError(
        'Catalog plugin mutations require interactive review; --json, --dry-run, and --force are not supported.',
        'INVALID_ARGUMENT',
      );
    if (!['--catalog', '--client', '--scope'].includes(key) || values.has(key))
      throw new CatalogError(usage, 'INVALID_ARGUMENT');
    const value = rest[++index];
    if (!value || value.startsWith('--')) throw new CatalogError(`${key} requires a value`, 'INVALID_ARGUMENT');
    values.set(key, value);
  }
  const catalog = values.get('--catalog');
  const client = values.get('--client');
  const scope = values.get('--scope');
  if (
    !isPluginClient(client) ||
    (scope && !['user', 'project', 'local', 'managed'].includes(scope)) ||
    (operation === 'install' ? !catalog : Boolean(catalog))
  )
    throw new CatalogError(usage, 'INVALID_ARGUMENT');
  requirePluginTerminal();
  const manager = createPluginManager(process.cwd());
  if (operation !== 'install') {
    return confirmPluginAction(
      await manager.prepare({
        client,
        operation: operation as PluginOperation,
        target: requested,
        scope: scope as PluginScope | undefined,
      }),
    );
  }
  const candidates = readCatalogPlugins().filter(
    (plugin) =>
      plugin.catalog.toUpperCase() === catalog!.toUpperCase() &&
      plugin.client === client &&
      (plugin.id === requested || (!requested.includes('@') && plugin.id.split('@')[0] === requested)),
  );
  if (!candidates.length)
    throw new CatalogError(`No indexed plugin '${requested}' for ${client} in catalog '${catalog}'.`);
  if (candidates.length > 1) {
    throw new CatalogError(
      `Plugin '${requested}' is ambiguous. Retry with a qualified ID: ${candidates.map((plugin) => `kitia ${operation} plugin ${plugin.id} --catalog ${plugin.catalog} --client ${plugin.client}`).join(' OR ')}.`,
      'AMBIGUOUS_RESOURCE',
    );
  }
  return confirmPluginAction(await manager.prepareCatalogInstall(candidates[0], scope as PluginScope | undefined));
}

export async function runPluginCommand(args: string[]) {
  if (args[0] === 'contribute') return contributePlugin(args.slice(1));
  const positional: string[] = [];
  const options = new Map<string, string>();
  const requested: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('-')) positional.push(arg);
    else if (arg === '--json' || arg === '--help' || arg === '-h' || arg === '--include-discovered')
      options.set(arg, 'true');
    else if (arg === '--client' && args[i + 1] && !args[i + 1].startsWith('-')) requested.push(args[++i]);
    else if (arg === '--scope' && args[i + 1] && !args[i + 1].startsWith('-') && !options.has(arg))
      options.set(arg, args[++i]);
    else throw new CatalogError(usage, 'INVALID_ARGUMENT');
  }
  if (!positional.length || options.has('--help') || options.has('-h')) {
    console.log(usage);
    return 0;
  }
  const manager = createPluginManager(process.cwd());
  const scope = options.get('--scope') as PluginScope | undefined;
  const json = options.has('--json');
  const [first, second, third] = positional;
  if (!requested.every(isPluginClient)) throw new CatalogError('Unknown plugin client.', 'INVALID_ARGUMENT');
  if (requested.length > 1 && (first !== 'marketplace' || second !== 'add'))
    throw new CatalogError('Only marketplace registration accepts multiple clients.', 'INVALID_ARGUMENT');
  if (new Set(requested).size !== requested.length)
    throw new CatalogError('Choose distinct native clients for this marketplace registration.', 'INVALID_ARGUMENT');
  const client = requested[0];
  const includeDiscovered = options.has('--include-discovered');
  if (includeDiscovered && (first !== 'marketplace' || second !== 'list' || positional.length !== 2 || scope || client))
    throw new CatalogError(
      '--include-discovered requires marketplace list without --client or --scope.',
      'INVALID_ARGUMENT',
    );
  const print = (value: object, lines: string[]) =>
    console.log(json ? JSON.stringify(value, null, 2) : lines.join('\n'));
  if (
    !scope &&
    ((first === 'list' && positional.length === 1) ||
      (first === 'marketplace' && second === 'list' && positional.length === 2))
  ) {
    const result = await manager.inventory(client);
    const issues = result.clients.flatMap((entry) =>
      entry.issues.map((message) => `${pluginClients[entry.client]}: ${message}`),
    );
    if (first === 'list') {
      print(result, [
        ...result.plugins.map(
          (entry) =>
            `${pluginClients[entry.client]} · ${entry.id} · ${entry.scope ?? 'No selectable scope'} · ${entry.enabled === undefined ? 'Enabled state unknown' : entry.enabled ? 'Enabled' : 'Disabled'}${entry.version ? ` · ${entry.version}` : ''}${entry.status ? ` · ${entry.status}` : ''}`,
        ),
        ...issues,
      ]);
    } else if (includeDiscovered) {
      const groups = groupMarketplaces(result.marketplaces, readCatalogMarketplaces());
      print({ marketplaces: result.marketplaces, clients: result.clients, groups }, [
        ...groups.map(({ name, source, registrations, catalogs }) => {
          const registered = [...new Set(registrations.map(({ client }) => pluginClients[client]))];
          return `${name} · ${source} · ${registered.join(', ') || 'Not registered'}${catalogs.length ? ` · Detected in: ${catalogs.join(', ')}` : ''}`;
        }),
        ...issues,
      ]);
    } else
      print({ marketplaces: result.marketplaces, clients: result.clients }, [
        ...result.marketplaces.map((entry) => `${pluginClients[entry.client]} · ${entry.name} · ${entry.source}`),
        ...issues,
      ]);
    return issues.length ? 2 : 0;
  }
  if (!scope && first === 'marketplace' && second === 'browse' && positional.length === 3 && client) {
    const rows = await manager.browse(client, third);
    print(
      rows,
      rows.length
        ? rows.map(
            (entry) =>
              `${entry.id}${entry.version ? ` · ${entry.version}` : ''}${entry.description ? ` · ${entry.description}` : ''}`,
          )
        : ['No plugins reported by this marketplace.'],
    );
    return 0;
  }
  const operation = first === 'marketplace' ? `marketplace-${second}` : first;
  const target = first === 'marketplace' ? third : second;
  if (
    !client ||
    !target ||
    positional.length !== (first === 'marketplace' ? 3 : 2) ||
    !pluginOperations.some((op) => op === operation)
  ) {
    throw new CatalogError(usage, 'INVALID_ARGUMENT');
  }
  if (first === 'marketplace' && scope) {
    throw new CatalogError('Marketplace commands do not accept --scope.', 'INVALID_ARGUMENT');
  }
  if (json) {
    throw new CatalogError(
      'Plugin changes require a terminal for explicit confirmation. No plugin state was changed.',
      'PLUGIN_CONFIRMATION_REQUIRED',
    );
  }
  requirePluginTerminal();
  if (requested.length > 1) {
    const prepared = await prepareMarketplaceRegistration(manager, { source: target, clients: requested });
    console.log(marketplaceRegistrationReviewLines(prepared.review).join('\n'));
    if (!prepared.review.clients.some(({ ready }) => ready)) return 1;
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      if (
        !/^y(?:es)?$/i.test((await prompt.question('Register this marketplace for the ready clients? [y/N] ')).trim())
      )
        return 0;
      const results = await prepared.apply();
      for (const result of results)
        (result.ok ? console.log : console.error)(marketplaceRegistrationResultLine(result));
      return results.every(({ ok }) => ok) ? 0 : 1;
    } finally {
      prompt.close();
    }
  }
  const prepared = await manager.prepare({ client, operation: operation as PluginOperation, target, scope });
  return confirmPluginAction(prepared);
}
