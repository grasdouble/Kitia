import { createInterface } from 'node:readline/promises';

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

const usage = `Usage:
  kitia plugin list [--client <claude|copilot|omp>] [--json]
  kitia plugin marketplace list [--client <client>] [--json]
  kitia plugin marketplace browse <name> --client <client> [--json]
  kitia plugin marketplace <add|update|remove> <source-or-name> --client <client> [--scope <scope>]
  kitia plugin <install|update|enable|disable|uninstall> <plugin> --client <client> [--scope <scope>]
Mutations require interactive confirmation. Claude and Oh My Pi use their native scopes where supported.`;

export async function runPluginCommand(args: string[]) {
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
