import { createInterface } from 'node:readline/promises';

import { readPluginContributionRequest } from '../application/plugin-contribution.js';
import { createPluginManager } from '../application/plugins.js';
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

const usage = `Usage:
  kitia plugin list [--client <claude|copilot|omp>] [--json]
  kitia plugin marketplace list [--client <client>] [--json]
  kitia plugin marketplace browse <name> --client <client> [--json]
  kitia plugin marketplace <add|update|remove> <source-or-name> --client <client> [--scope <scope>]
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

export async function runPluginCommand(args: string[]) {
  if (args[0] === 'contribute') return contributePlugin(args.slice(1));
  const positional: string[] = [];
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('-')) positional.push(arg);
    else if (arg === '--json' || arg === '--help' || arg === '-h') options.set(arg, 'true');
    else if (
      (arg === '--client' || arg === '--scope') &&
      args[i + 1] &&
      !args[i + 1].startsWith('-') &&
      !options.has(arg)
    )
      options.set(arg, args[++i]);
    else throw new CatalogError(usage, 'INVALID_ARGUMENT');
  }
  if (!positional.length || options.has('--help') || options.has('-h')) {
    console.log(usage);
    return 0;
  }
  const manager = createPluginManager(process.cwd());
  const requested = options.get('--client');
  const scope = options.get('--scope') as PluginScope | undefined;
  const json = options.has('--json');
  if (requested && !isPluginClient(requested)) throw new CatalogError('Unknown plugin client.', 'INVALID_ARGUMENT');
  const client = requested as PluginClient | undefined;
  const [first, second, third] = positional;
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
  if (json || !process.stdin.isTTY || !process.stdout.isTTY) {
    throw new CatalogError(
      'Plugin changes require a terminal for explicit confirmation. No plugin state was changed.',
      'PLUGIN_CONFIRMATION_REQUIRED',
    );
  }
  const prepared = await manager.prepare({ client, operation: operation as PluginOperation, target, scope });
  console.log(pluginReviewLines(prepared.review).join('\n'));
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!/^y(?:es)?$/i.test((await prompt.question('Apply this action? [y/N] ')).trim())) return 0;
    let outcome = await prepared.apply();
    while (outcome.retry && outcome.result.approval) {
      console.error(outcome.result.message);
      console.log(outcome.result.approval.command);
      if (!/^y(?:es)?$/i.test((await prompt.question('Accept this exact native command? [y/N] ')).trim())) return 1;
      outcome = await outcome.retry();
    }
    (outcome.result.ok ? console.log : console.error)(outcome.result.message);
    return outcome.result.ok ? 0 : 1;
  } finally {
    prompt.close();
  }
}
