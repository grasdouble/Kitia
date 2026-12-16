import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import type { PluginContributionRequest } from '../core/plugins/contribution.js';
import {
  isPluginClient,
  pluginClients,
  pluginOperations,
  pluginScopes,
  type NativeMarketplace,
  type NativePlugin,
  type PluginClient,
  type PluginInventory,
  type PluginOperation,
  type PluginRequest,
  type PluginResult,
  type PluginReview,
  type PluginScope,
} from '../core/plugins/model.js';
import { CatalogError } from '../core/resources/model.js';
import { createPluginContributionWorkflow, type PreparedPluginContribution } from './plugin-contribution.js';

type NativeOutput = { stdout: string; stderr: string; ok: boolean };
type Run = (client: PluginClient, args: string[], cwd: string) => Promise<NativeOutput>;
type Row = Record<string, unknown>;

const execNative = promisify(execFile);
const runNative: Run = async (client, args, cwd) => {
  const child = execNative(client, ['plugin', ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    timeout: 45_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  child.child.stdin?.end();
  try {
    return { ...(await child), ok: true };
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
    if (typeof failure.code !== 'number') throw error;
    return { ok: false, stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' };
  }
};

const qualified = /^[a-z\d][a-z\d._-]*@[a-z\d][a-z\d._-]*$/i;
const namePattern = /^[a-z\d][a-z\d._-]*$/i;
const npmName = /^(?:@[a-z\d][a-z\d._-]*\/)?[a-z\d][a-z\d._-]*$/i;
const existingOperations: PluginOperation[] = ['update', 'enable', 'disable', 'uninstall'];
const nativeScopes = ['user', 'project', 'local', 'managed'] as const;

function invalid(message: string): never {
  throw new CatalogError(message, 'INVALID_ARGUMENT');
}

function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Unrecognized native object.');
  return value as Row;
}
function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new Error('Unrecognized native list.');
  return value.map(row);
}
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
function field(value: unknown): string {
  const result = text(value);
  if (!result) throw new Error('Required native field is missing.');
  return result;
}
function bool(value: unknown) {
  return typeof value === 'boolean' ? value : undefined;
}
function safe(value: string) {
  return value.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim();
}
function readable(error: unknown) {
  return error instanceof Error ? safe(error.message) : 'Native plugin command failed.';
}
function provenance(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return text(value);
  const { source, url, repo, path: file, ref, sha, package: pkg } = row(value);
  return (
    [text(url) ?? text(repo) ?? text(pkg) ?? text(source), text(file), text(sha) ?? text(ref)]
      .filter(Boolean)
      .join(' · ') || undefined
  );
}

function installed(client: PluginClient, value: unknown): NativePlugin[] {
  if (client === 'omp') {
    const { npm, marketplace } = row(value);
    return [
      ...rows(npm).map((item): NativePlugin => ({
        client,
        id: field(item.name),
        version: text(item.version),
        enabled: bool(item.enabled),
        provenance: provenance(item.source),
        installed: true,
        operations: existingOperations,
      })),
      ...rows(marketplace).map((item): NativePlugin => {
        const id = field(item.id);
        if (!qualified.test(id)) throw new Error('Unrecognized Oh My Pi marketplace plugin ID.');
        const entries = rows(item.entries);
        const [entry] = entries;
        return {
          client,
          id,
          marketplace: id.split('@')[1],
          scope: field(item.scope),
          installed: true,
          version: text(entry?.version),
          enabled: entry ? (bool(entry.enabled) ?? true) : undefined,
          status: item.shadowedBy === 'project' ? 'Shadowed by project' : undefined,
          operations: existingOperations,
        };
      }),
    ];
  }
  return rows(value).map((item): NativePlugin => {
    const id = field(client === 'claude' ? item.id : item.name);
    const marketplace = client === 'claude' ? id.split('@')[1] : text(item.marketplace);
    const enabled = bool(item.enabled);
    if (client === 'copilot')
      return {
        client,
        id: marketplace ? `${id}@${marketplace}` : id,
        installed: true,
        marketplace,
        version: text(item.version),
        enabled,
        provenance: provenance(item.installedFrom) ?? provenance(item.source),
        operations: item.source === 'builtin' ? ['enable', 'disable'] : existingOperations,
      };
    const scope = field(item.scope);
    const canToggle = ['user', 'project', 'local'].includes(scope);
    const status = marketplace === 'synced' ? 'Synced' : marketplace === 'skills-dir' ? 'Skills directory' : undefined;
    const loadErrors = Array.isArray(item.errors)
      ? item.errors.flatMap((error) => (typeof error === 'string' ? [safe(error)] : []))
      : [];
    return {
      client,
      id,
      marketplace,
      scope,
      installed: true,
      enabled,
      version: text(item.folderVersion) ?? text(item.version),
      provenance: text(item.readFromFolder),
      status: loadErrors.length ? loadErrors.join(' · ') : status,
      components:
        item.mcpServers && typeof item.mcpServers === 'object'
          ? ['MCP servers (reported by Claude; other components unknown)']
          : undefined,
      operations:
        status === 'Synced' && item.requiredByOrganization !== true
          ? ['enable', 'disable']
          : marketplace && !['synced', 'skills-dir', 'inline', 'builtin'].includes(marketplace)
            ? canToggle
              ? existingOperations
              : scope === 'managed'
                ? ['update']
                : []
            : [],
    };
  });
}

function marketplaces(client: PluginClient, value: string): NativeMarketplace[] {
  if (client === 'omp') {
    if (value.startsWith('No marketplaces configured')) return [];
    const [header, ...lines] = value.trimEnd().split(/\r?\n/);
    if (header !== 'Configured Marketplaces:') throw new Error('Unrecognized Oh My Pi marketplace list.');
    return lines
      .filter((line) => line.trim())
      .map((line) => {
        const match = /^  ([\w.-]+)  (.+)$/.exec(line);
        if (!match) throw new Error('Unrecognized Oh My Pi marketplace row.');
        return { client, name: match[1], source: match[2] };
      });
  }
  return rows(JSON.parse(value)).map((item) => ({
    client,
    name: field(item.name),
    source:
      client === 'claude'
        ? [text(item.repo) ?? text(item.url) ?? text(item.path) ?? field(item.source), text(item.ref)]
            .filter(Boolean)
            .join(' # ')
        : field(item.source),
    builtIn: item.isDefault === true,
    ...(client === 'claude' &&
    ((item.source !== 'github' && item.source !== 'git') ||
      (item.path != null && item.path !== '.claude-plugin/marketplace.json') ||
      (item.sparsePaths != null && (!Array.isArray(item.sparsePaths) || item.sparsePaths.length > 0)) ||
      item.sha != null)
      ? { unsupportedContributionSource: true as const }
      : {}),
  }));
}

function available(market: NativeMarketplace, value: string): NativePlugin[] {
  const { client, name } = market;
  if (client === 'omp') {
    const [header, ...lines] = value.trimEnd().split(/\r?\n/);
    if (header === `No plugins found in ${name}`) return [];
    if (header !== `Available Plugins (${name}):`) throw new Error('Unrecognized Oh My Pi marketplace browse output.');
    return lines.flatMap((line): NativePlugin[] => {
      if (!line || line.startsWith('    ')) return [];
      const match = /^  ([a-z\d][a-z\d._-]*)(?:@([^\s]+))?$/i.exec(line);
      if (!match) throw new Error('Unrecognized Oh My Pi available plugin row.');
      return [
        {
          client,
          id: `${match[1]}@${name}`,
          version: match[2],
          marketplace: name,
          provenance: market.source,
          installed: false,
          operations: ['install'],
        },
      ];
    });
  }
  const data = JSON.parse(value) as unknown;
  return (
    client === 'claude' ? rows(row(data).available).filter((item) => item.marketplaceName === name) : rows(data)
  ).map((item) => ({
    client,
    id: client === 'claude' ? field(item.pluginId) : `${field(item.name)}@${name}`,
    marketplace: name,
    provenance: provenance(item.source) ?? market.source,
    description: text(item.description),
    version: text(item.version),
    installed: false,
    operations: ['install'],
  }));
}

export function readPluginRequest(value: unknown): PluginRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Invalid plugin request.');
  const { client, operation, target, scope } = value as Row;
  if (
    !isPluginClient(client) ||
    !pluginOperations.some((op) => op === operation) ||
    typeof target !== 'string' ||
    target.trim() !== target ||
    !target ||
    target.length > 4096 ||
    target.startsWith('-') ||
    safe(target) !== target ||
    (scope !== undefined && !nativeScopes.some((item) => item === scope))
  )
    invalid('Invalid plugin client, action, target, or scope.');
  return { client, operation: operation as PluginOperation, target, scope: scope as PluginScope | undefined };
}

export interface PreparedPlugin {
  review: PluginReview;
  apply: () => Promise<AppliedPlugin>;
}
export interface PluginManager {
  inventory(client?: PluginClient): Promise<PluginInventory>;
  browse(client: PluginClient, name: string): Promise<NativePlugin[]>;
  prepare(input: PluginRequest): Promise<PreparedPlugin>;
  prepareContribution(input: PluginContributionRequest): Promise<PreparedPluginContribution>;
}
export function createPluginManager(cwd: string, run: Run = runNative): PluginManager {
  async function read(client: PluginClient, args: string[]) {
    const result = await run(client, args, cwd);
    if (!result.ok) throw new Error(safe(result.stderr || result.stdout) || `${client} plugin ${args[0]} failed.`);
    return result.stdout;
  }
  const listInstalled = async (client: PluginClient) =>
    installed(client, JSON.parse(await read(client, ['list', '--json'])));
  const listMarkets = async (client: PluginClient) =>
    marketplaces(client, await read(client, ['marketplace', 'list', ...(client === 'omp' ? [] : ['--json'])]));

  async function browse(client: PluginClient, name: string) {
    if (!namePattern.test(name)) invalid('Select a named native marketplace.');
    const market = (await listMarkets(client)).find((candidate) => candidate.name === name);
    if (!market) return invalid('This marketplace is not registered in the selected client.');
    return available(
      market,
      await read(
        client,
        client === 'claude'
          ? ['list', '--available', '--json']
          : client === 'omp'
            ? ['discover', name]
            : ['marketplace', 'browse', name, '--json'],
      ),
    );
  }

  async function inventory(client?: PluginClient): Promise<PluginInventory> {
    const clients = client ? [client] : (Object.keys(pluginClients) as PluginClient[]);
    const results = await Promise.all(
      clients.map(async (client) => {
        const issues: string[] = [];
        const [plugins, marketplaces] = await Promise.all([
          listInstalled(client).catch((error: unknown) => {
            issues.push(`Installed plugins unavailable: ${readable(error)}`);
            return [];
          }),
          listMarkets(client).catch((error: unknown) => {
            issues.push(`Marketplaces unavailable: ${readable(error)}`);
            return [];
          }),
        ]);
        return { plugins, marketplaces, client, issues };
      }),
    );
    return {
      plugins: results.flatMap((r) => r.plugins),
      marketplaces: results.flatMap((r) => r.marketplaces),
      clients: results.map(({ client, issues }) => ({ client, issues })),
    };
  }

  async function prepare(input: PluginRequest) {
    const request = readPluginRequest(input);
    const { client, operation, target, scope } = request;
    let source: string | undefined;
    let plugin: NativePlugin | undefined;
    let notice: string | undefined;
    let nativeTarget = target;
    if (operation === 'marketplace-add') {
      await listMarkets(client);
      if (/^(?:\.\.?[/\\]|\.agents(?:[/\\]|$))/.test(target)) nativeTarget = path.resolve(cwd, target);
      source = nativeTarget;
      notice = 'Registers a source only. No plugin is installed or enabled.';
    } else if (operation === 'marketplace-update' || operation === 'marketplace-remove') {
      if (!namePattern.test(target)) return invalid('Select a named native marketplace.');
      const selected = (await listMarkets(client)).find((market) => market.name === target);
      if (!selected) return invalid('This marketplace is not registered in the selected client.');
      source = selected.source;
      if (operation === 'marketplace-remove') {
        if (selected.builtIn) return invalid('This built-in marketplace cannot be removed.');
        notice =
          client === 'claude'
            ? 'Removing the last declaration can uninstall plugins and delete their saved data.'
            : client === 'copilot'
              ? 'Copilot can refuse removal while plugins from this marketplace are installed. Kitia does not force removal.'
              : 'Installed plugins are retained.';
      }
    } else if (operation === 'install') {
      if (!qualified.test(target)) return invalid('Select a plugin as name@marketplace.');
      const market = target.split('@')[1];
      plugin = (await browse(client, market)).find((entry) => entry.id === target);
      if (!plugin && client === 'claude') {
        const existing = (await listInstalled(client)).find(
          (entry) => entry.id === target && entry.operations.includes('update'),
        );
        if (existing) plugin = { ...existing, components: undefined };
      }
      if (!plugin) return invalid('This plugin is not offered by the selected marketplace.');
      source = plugin.provenance ?? market;
    } else {
      if (!qualified.test(target) && !npmName.test(target)) return invalid('Select an installed plugin.');
      const all = await listInstalled(client);
      const matches = all.filter(
        (entry) =>
          entry.id === target &&
          (client === 'claude' || client === 'omp'
            ? entry.scope === scope || (!entry.scope && !scope) || (entry.marketplace === 'synced' && !scope)
            : !scope),
      );
      if (matches.length !== 1)
        return invalid('Choose exactly one installed plugin and its native installation scope.');
      plugin = matches[0];
      if (!plugin.operations.includes(operation))
        return invalid('This native plugin does not support the requested operation.');
      if (client === 'copilot') {
        nativeTarget = target.split('@')[0];
        if (all.some((entry) => entry !== plugin && entry.id.split('@')[0] === nativeTarget)) {
          return invalid('Copilot CLI documents name-based mutations, but this name is ambiguous in its inventory.');
        }
      }
      if (
        client === 'omp' &&
        !plugin.marketplace &&
        all.some((entry) => entry.marketplace && entry.id.split('@')[0] === target)
      ) {
        return invalid('Oh My Pi also matches marketplace plugins by bare name; this package name is ambiguous.');
      }
      source = plugin.provenance;
      if (plugin.marketplace && (!source || operation === 'update')) {
        const market = (await listMarkets(client)).find((entry) => entry.name === plugin?.marketplace);
        if (market) source = market.source;
      }
      if (operation === 'uninstall' && client === 'claude') notice = 'Native uninstall can delete saved plugin data.';
    }
    const scopes = pluginScopes(client, operation, plugin);
    if (scopes.length ? !scopes.some((option) => option === scope) : scope !== undefined) {
      return invalid(
        scopes.length ? `Select a native scope: ${scopes.join(', ')}.` : 'This action does not accept a scope.',
      );
    }
    const args = operation.startsWith('marketplace-')
      ? ['marketplace', operation.slice(12), nativeTarget]
      : [operation === 'update' && client === 'omp' ? 'upgrade' : operation, nativeTarget];
    if (scope) args.push('--scope', scope);
    if (client === 'claude') {
      const help = await read(client, [...args.slice(0, operation.startsWith('marketplace-') ? 2 : 1), '--help']);
      if (!help.includes('--json') || (scope && !help.includes('--scope'))) {
        return invalid('This Claude Code version does not expose the required structured result or scope.');
      }
      args.push('--json');
    }
    const review: PluginReview = {
      ...request,
      target,
      provenance: safe(source ?? plugin?.marketplace ?? 'Unknown (not reported by client)'),
      ...(operation !== 'update' && plugin?.components ? { components: plugin.components } : {}),
      notice,
    };
    let used = false;
    function makeApply(approval?: string) {
      let consumed = false;
      return async () => {
        if (consumed || (!approval && used))
          return invalid('This plugin confirmation has already been used. Review the action again.');
        consumed = true;
        if (!approval) used = true;
        const result = await run(client, approval ? [...args, '--accept-command', approval] : args, cwd);
        let response: PluginResult = {
          ok: result.ok,
          message: safe([result.stderr, result.stdout].filter(Boolean).join('\n')),
        };
        let retry: (() => Promise<AppliedPlugin>) | undefined;
        if (client === 'claude') {
          let payload: Row;
          try {
            payload = row(JSON.parse(result.stdout.trim().split('\n').at(-1) || ''));
          } catch {
            return {
              result: {
                ...response,
                ok: false,
                message: response.message || 'Claude did not report a structured result.',
              },
            };
          }
          if (typeof payload.message === 'string')
            response = {
              ok: result.ok && payload.outcome === 'ok',
              message: safe([payload.message, result.stderr].filter(Boolean).join('\n')),
            };
          if (
            !response.ok &&
            (operation === 'install' || operation === 'update') &&
            payload.shownCommand &&
            typeof payload.shownCommand === 'object'
          ) {
            const command = row(payload.shownCommand);
            const digest = text(command.sha256);
            // Claude binds this digest to the exact command, plugin and catalog. Never forward --yes.
            if (digest && /^[a-f0-9]{64}$/i.test(digest)) {
              const displayed =
                text(command.command) ?? result.stdout.trim().split('\n').slice(0, -1).join('\n').trim();
              if (displayed) {
                response.approval = { digest, command: displayed };
                retry = makeApply(digest);
              }
            }
          }
        }
        return { result: response, retry };
      };
    }
    return { review, apply: makeApply() };
  }
  return { inventory, browse, prepare, prepareContribution: createPluginContributionWorkflow(cwd, listMarkets) };
}

export interface AppliedPlugin {
  result: PluginResult;
  retry?: () => Promise<AppliedPlugin>;
}
