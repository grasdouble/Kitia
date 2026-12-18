import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { PluginContributionRequest } from '../core/plugins/contribution.js';
import { prepareCopilotProjectActivation, readCopilotProjectDeclarations } from '../core/plugins/copilot-project.js';
import { inspectNativeMarketplaceOffers } from '../core/plugins/marketplace-inspection.js';
import {
  isInstalledMarketplacePlugin,
  isPluginClient,
  isPluginRequestTarget,
  pluginClients,
  pluginOperations,
  pluginScopes,
  type CatalogPlugin,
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
import { githubMarketplaceRepository } from '../core/plugins/repository.js';
import { CatalogError } from '../core/resources/model.js';
import { requireCurrentCatalogPlugin } from './catalog-plugins.js';
import type { SourceInspection } from './catalog-preview.js';
import { createPluginContributionWorkflow, type PreparedPluginContribution } from './plugin-contribution.js';

type NativeOutput = { stdout: string; stderr: string; ok: boolean };
type Run = (client: PluginClient, args: string[], cwd: string) => Promise<NativeOutput>;
type Row = Record<string, unknown>;

const execNative = promisify(execFile);
async function executeNative(binary: string, args: string[], cwd: string): Promise<NativeOutput> {
  const child = execNative(binary, ['plugin', ...args], {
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
}

async function nativeFallback(client: PluginClient, cwd: string): Promise<string | undefined> {
  if (process.platform === 'win32') return undefined;
  const shimDir = path.resolve(cwd, process.env.ASDF_DATA_DIR || path.join(os.homedir(), '.asdf'), 'shims');
  const search = (process.env.PATH ?? '/usr/bin:/bin').split(path.delimiter);
  if (process.platform === 'darwin') search.push(process.arch === 'arm64' ? '/opt/homebrew/bin' : '/usr/local/bin');
  let blockedByAsdf = false;
  for (const dir of search) {
    const absolute = path.resolve(cwd, dir);
    if (blockedByAsdf && (!path.isAbsolute(dir) || absolute === shimDir)) continue;
    const file = path.join(absolute, client);
    try {
      if (!(await stat(file)).isFile()) continue;
      await access(file, constants.X_OK);
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) continue;
      throw error;
    }
    if (blockedByAsdf) return file;
    if (absolute !== shimDir) return undefined;
    blockedByAsdf = true;
  }
  return undefined;
}

const runNative: Run = async (client, args, cwd) => {
  const result = await executeNative(client, args, cwd);
  // Only retry a shim that rejected dispatch, not a command that the native client ran.
  if (
    result.ok ||
    result.stdout.trim() ||
    !result.stderr.trimStart().startsWith(`No version is set for command ${client}\n`)
  )
    return result;
  const fallback = await nativeFallback(client, cwd);
  return fallback ? executeNative(fallback, args, cwd) : result;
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

const externalOffers = new WeakSet<NativePlugin>();

function availableJsonPlugin({ client, name, source }: NativeMarketplace, item: Row): NativePlugin {
  const reportedSource = item.source && typeof item.source === 'object' ? row(item.source) : undefined;
  const externalSource =
    reportedSource &&
    (text(reportedSource.url) ||
      text(reportedSource.repo) ||
      text(reportedSource.package) ||
      ['url', 'git-subdir', 'git', 'github', 'npm', 'pip'].includes(String(reportedSource.source)));
  const plugin: NativePlugin = {
    client,
    id: client === 'claude' ? field(item.pluginId) : `${field(item.name)}@${name}`,
    marketplace: name,
    provenance: provenance(item.source) ?? source,
    description: text(item.description),
    version: text(item.version),
    installed: false,
    operations: ['install'],
  };
  if (externalSource) externalOffers.add(plugin);
  return plugin;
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
  ).map((item) => availableJsonPlugin(market, item));
}

export function readPluginRequest(value: unknown): PluginRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Invalid plugin request.');
  const { client, operation, target, scope } = value as Row;
  if (
    !isPluginClient(client) ||
    typeof operation !== 'string' ||
    !pluginOperations.some((op) => op === operation) ||
    !isPluginRequestTarget(target) ||
    (scope !== undefined && !nativeScopes.some((item) => item === scope))
  )
    invalid('Invalid plugin client, action, target, or scope.');
  if (operation.startsWith('marketplace-') && scope !== undefined)
    invalid('Marketplace commands do not accept a scope.');
  return { client, operation: operation as PluginOperation, target, scope: scope as PluginScope | undefined };
}

export interface PreparedPlugin {
  review: PluginReview;
  apply: () => Promise<AppliedPlugin>;
}
type MarketplaceOffer = { market: NativeMarketplace; plugin: NativePlugin };
type PreviewIssue = { market: NativeMarketplace; message: string };
type MarketplacePreview =
  | {
      kind: 'preview';
      offer: MarketplaceOffer & { repository?: string };
      inspection: SourceInspection;
      issues: PreviewIssue[];
    }
  | {
      kind: 'variants';
      variants: {
        path: string;
        offers: (MarketplaceOffer & { manifest: string; path: string; repository?: string })[];
        inspect: () => Promise<SourceInspection>;
      }[];
      issues: PreviewIssue[];
    };

export interface PluginManager {
  inventory(client?: PluginClient): Promise<PluginInventory>;
  browse(client: PluginClient, name: string): Promise<NativePlugin[]>;
  browseRegistered(marketplaces: readonly NativeMarketplace[]): Promise<{
    offers: Array<{ market: NativeMarketplace; plugin: NativePlugin }>;
    issues: string[];
  }>;
  prepare(input: PluginRequest): Promise<PreparedPlugin>;
  prepareCatalogInstall(plugin: CatalogPlugin, scope?: PluginScope): Promise<PreparedPlugin>;
  prepareContribution(input: PluginContributionRequest): Promise<PreparedPluginContribution>;
  previewMarketplaceOffers(offers: readonly MarketplaceOffer[]): Promise<MarketplacePreview>;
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
    return browseMarket(market);
  }

  async function verifyPreviewOffer({ market, plugin }: MarketplaceOffer, readMarkets = listMarkets) {
    if (
      !isPluginClient(market?.client) ||
      !market.name ||
      plugin?.client !== market.client ||
      plugin.marketplace !== market.name ||
      plugin.installed
    )
      invalid('Select an available offer from the exact registered marketplace.');
    const current = (await readMarkets(market.client)).filter((candidate) => candidate.name === market.name);
    if (current.length !== 1 || current[0].source !== market.source)
      invalid('The marketplace registration changed or is ambiguous; browse it again.');
    return { market: current[0], plugin, reportsExternal: externalOffers.has(plugin) };
  }

  async function previewMarketplaceOffers(offers: readonly MarketplaceOffer[]): Promise<MarketplacePreview> {
    const reads = new Map<PluginClient, ReturnType<typeof listMarkets>>();
    const verified: Awaited<ReturnType<typeof verifyPreviewOffer>>[] = [];
    const issues: PreviewIssue[] = [];
    const registrations = await Promise.allSettled(
      offers.map((offer) =>
        verifyPreviewOffer(offer, (client) => {
          const read = reads.get(client) ?? listMarkets(client);
          reads.set(client, read);
          return read;
        }),
      ),
    );
    registrations.forEach((result, index) => {
      if (result.status === 'fulfilled') verified.push(result.value);
      else
        issues.push({
          market: offers[index].market,
          message: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
    });
    function unavailable(failures = issues): never {
      return invalid(
        failures
          .map(({ market, message }) => `${pluginClients[market.client]} · ${market.name}: ${message}`)
          .join('\n') || 'Select an available marketplace offer.',
      );
    }
    if (!verified.length) unavailable();
    const result = await inspectNativeMarketplaceOffers(cwd, verified);
    issues.push(...result.issues);
    if (result.kind === 'preview') return { ...result, issues };
    if (!result.variants.length) unavailable();
    return {
      kind: 'variants',
      issues,
      variants: result.variants.map(({ ref, offers }) => {
        const [offer] = offers;
        return {
          path: offer.path,
          offers,
          async inspect() {
            const selected = await verifyPreviewOffer(offer);
            const pinned = await inspectNativeMarketplaceOffers(cwd, [selected], {
              path: offer.path,
              ref,
              manifest: offer.manifest,
            });
            return pinned.kind === 'preview' ? pinned.inspection : unavailable(pinned.issues);
          },
        };
      }),
    };
  }

  async function browseMarket(market: NativeMarketplace) {
    const { client, name } = market;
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

  async function browseRegistered(marketplaces: readonly NativeMarketplace[]) {
    let claudeOffers: Promise<Map<string, Row[]>> | undefined;
    const sections = await Promise.all(
      marketplaces.map(
        async (market): Promise<{ market: NativeMarketplace; plugins: NativePlugin[] } | { issue: string }> => {
          const { client, name } = market;
          try {
            if (!namePattern.test(name)) invalid('Select a named native marketplace.');
            if (client !== 'claude') return { market, plugins: await browseMarket(market) };
            // Claude reports available plugins for all of its marketplaces in one response.
            claudeOffers ??= read('claude', ['list', '--available', '--json']).then((value) => {
              const byName = new Map<string, Row[]>();
              for (const item of rows(row(JSON.parse(value)).available)) {
                const name = text(item.marketplaceName);
                if (!name) continue;
                const entries = byName.get(name);
                if (entries) entries.push(item);
                else byName.set(name, [item]);
              }
              return byName;
            });
            const entries = (await claudeOffers).get(name);
            return { market, plugins: entries?.map((item) => availableJsonPlugin(market, item)) ?? [] };
          } catch (error) {
            return {
              issue: `${pluginClients[client]} · ${name}: ${error instanceof Error ? error.message : String(error)}`,
            };
          }
        },
      ),
    );
    const offers: Array<{ market: NativeMarketplace; plugin: NativePlugin }> = [];
    const issues: string[] = [];
    for (const result of sections) {
      if ('issue' in result) issues.push(result.issue);
      else for (const plugin of result.plugins) offers.push({ market: result.market, plugin });
    }
    return { offers, issues };
  }

  async function verifyCopilotMarketplace(name: string, repository: string, required: boolean) {
    const matches = (await listMarkets('copilot')).filter((market) => market.name.toLowerCase() === name.toLowerCase());
    if (!matches.length) {
      if (required) return invalid('The Copilot marketplace is no longer registered.');
      return;
    }
    const [market] = matches;
    if (
      matches.length !== 1 ||
      market.name !== name ||
      githubMarketplaceRepository(market.source)?.toLowerCase() !== repository.toLowerCase()
    )
      return invalid(`The native Copilot marketplace ${name} conflicts with https://github.com/${repository}.`);
    return market;
  }

  function projectActivation(
    id: string,
    marketplace: string,
    repository: string,
    verify: () => Promise<unknown>,
  ): PreparedPlugin {
    const reviewed = prepareCopilotProjectActivation(cwd, id, marketplace, repository);
    let used = false;
    return {
      review: {
        client: 'copilot',
        operation: 'install',
        target: id,
        scope: 'project',
        provenance: `https://github.com/${repository}`,
        projectSettings: reviewed.file,
        notice: [
          reviewed.addMarketplace ? `Add marketplace ${marketplace} to the repository settings.` : undefined,
          'Copilot will resolve the plugin when you open this project. Kitia does not change user activation, other repositories, or the installed version.',
        ]
          .filter(Boolean)
          .join(' '),
      },
      async apply() {
        if (used) return invalid('This plugin confirmation has already been used. Review the action again.');
        used = true;
        await verify();
        reviewed.apply();
        return {
          result: {
            ok: true,
            message: reviewed.alreadyConfigured
              ? 'Plugin is already declared in the Copilot repository settings.'
              : 'Plugin declared in the Copilot repository settings. Start a new Copilot session in this project to apply it.',
          },
        };
      },
    };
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
        let copilotProjectPlugins: string[] | undefined;
        if (client === 'copilot') {
          try {
            copilotProjectPlugins = readCopilotProjectDeclarations(cwd);
          } catch (error) {
            issues.push(`Project plugin declarations unavailable: ${readable(error)}`);
          }
        }
        return { plugins, marketplaces, client, issues, copilotProjectPlugins };
      }),
    );
    return {
      plugins: results.flatMap((r) => r.plugins).filter(isInstalledMarketplacePlugin),
      marketplaces: results.flatMap((r) => r.marketplaces),
      clients: results.map(({ client, issues }) => ({ client, issues })),
      copilotProjectPlugins: results.find(({ client }) => client === 'copilot')?.copilotProjectPlugins,
    };
  }

  async function prepare(input: PluginRequest, verifiedMarket?: NativeMarketplace) {
    const request = readPluginRequest(input);
    const { client, operation, target, scope } = request;
    const copilotInstall = client === 'copilot' && operation === 'install';
    if (copilotInstall && scope === 'project') {
      if (!qualified.test(target)) return invalid('Select a plugin as name@marketplace.');
      const marketplace = target.split('@')[1];
      const market = (await listMarkets(client)).find((candidate) => candidate.name === marketplace);
      const repository = market && githubMarketplaceRepository(market.source);
      if (!market || !repository)
        return invalid(
          'Copilot Project scope requires a registered GitHub marketplace. Use Browse for a catalog offer.',
        );
      await verifyCopilotMarketplace(marketplace, repository, true);
      if (!(await browseMarket(market)).some((plugin) => plugin.id === target))
        return invalid('This plugin is not offered by the selected marketplace.');
      return projectActivation(target, marketplace, repository, async () => {
        const current = await verifyCopilotMarketplace(marketplace, repository, true);
        if (!current || !(await browseMarket(current)).some((plugin) => plugin.id === target))
          return invalid('This plugin is no longer offered by the selected marketplace.');
      });
    }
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
            ? 'Only the user declaration is removed. If it is the last declaration, Claude can uninstall plugins and delete their saved data.'
            : client === 'copilot'
              ? 'Copilot can refuse removal while plugins from this marketplace are installed. Kitia does not force removal.'
              : 'Installed plugins are retained.';
      }
    } else if (operation === 'install') {
      if (!qualified.test(target)) return invalid('Select a plugin as name@marketplace.');
      const market = target.split('@')[1];
      plugin = (await (verifiedMarket ? browseMarket(verifiedMarket) : browse(client, market))).find(
        (entry) => entry.id === target,
      );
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
    const selectedScope = copilotInstall ? (scope ?? 'user') : scope;
    const scopes = pluginScopes(client, operation, plugin);
    if (scopes.length ? !scopes.some((option) => option === selectedScope) : selectedScope !== undefined) {
      return invalid(
        scopes.length ? `Select a native scope: ${scopes.join(', ')}.` : 'This action does not accept a scope.',
      );
    }
    const args = operation.startsWith('marketplace-')
      ? ['marketplace', operation.slice(12), nativeTarget]
      : [operation === 'update' && client === 'omp' ? 'upgrade' : operation, nativeTarget];
    // Claude marketplace removal without an explicit native scope removes every declaration.
    const nativeScope =
      client === 'claude' && (operation === 'marketplace-add' || operation === 'marketplace-remove') ? 'user' : scope;
    if (nativeScope && !copilotInstall) args.push('--scope', nativeScope);
    if (client === 'claude') {
      const help = await read(client, [...args.slice(0, operation.startsWith('marketplace-') ? 2 : 1), '--help']);
      if (!help.includes('--json') || (nativeScope && !help.includes('--scope'))) {
        return invalid('This Claude Code version does not expose the required structured result or scope.');
      }
      args.push('--json');
    }
    const review: PluginReview = {
      ...request,
      target,
      scope: nativeScope ?? selectedScope,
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
  async function prepareCatalogInstall(input: CatalogPlugin, scope?: PluginScope): Promise<PreparedPlugin> {
    const indexed = requireCurrentCatalogPlugin(input);
    const { client, id, marketplace, repository, catalog } = indexed;
    const target = `https://github.com/${repository}`;
    if (client === 'copilot' && scope === 'project') {
      await verifyCopilotMarketplace(marketplace, repository, false);
      return projectActivation(id, marketplace, repository, async () => {
        requireCurrentCatalogPlugin(indexed);
        await verifyCopilotMarketplace(marketplace, repository, false);
      });
    }
    const selectedScope = client === 'copilot' ? (scope ?? 'user') : scope;
    const scopes = pluginScopes(client, 'install');
    if (scopes.length ? !scopes.some((option) => option === selectedScope) : selectedScope !== undefined) {
      return invalid(
        scopes.length ? `Select a native scope: ${scopes.join(', ')}.` : 'This action does not accept a scope.',
      );
    }

    async function registered() {
      const matches = (await listMarkets(client)).filter(
        ({ name }) => name.toLowerCase() === marketplace.toLowerCase(),
      );
      if (!matches.length) return undefined;
      const [market] = matches;
      if (
        matches.length !== 1 ||
        market.name !== marketplace ||
        market.unsupportedContributionSource ||
        githubMarketplaceRepository(market.source)?.toLowerCase() !== repository.toLowerCase()
      ) {
        return invalid(`The native marketplace ${marketplace} conflicts with the catalog source ${target}.`);
      }
      return market;
    }

    async function verifyRegistration() {
      requireCurrentCatalogPlugin(indexed);
      const market = await registered();
      if (!market) return invalid(`The native marketplace ${marketplace} is no longer registered.`);
      return market;
    }

    function bindApply(apply: PreparedPlugin['apply']): PreparedPlugin['apply'] {
      return async () => {
        await verifyRegistration();
        const outcome = await apply();
        if (outcome.retry) return { ...outcome, retry: bindApply(outcome.retry) };
        return outcome;
      };
    }

    async function install(market: NativeMarketplace) {
      const prepared = await prepare({ client, operation: 'install', target: id, scope: selectedScope }, market);
      return {
        review: {
          ...prepared.review,
          notice: `Catalog: ${catalog} (${target}). The native client selects the package version.`,
        },
        apply: bindApply(prepared.apply),
      };
    }

    const market = await registered();
    if (market) return install(market);
    const registration = await prepare({ client, operation: 'marketplace-add', target });
    let applied = false;
    return {
      review: {
        ...registration.review,
        notice: `Register ${marketplace} for ${id} from ${catalog}${client === 'claude' ? '' : ' in the native client configuration'}. Installation requires a separate confirmation.`,
      },
      async apply() {
        if (applied) return invalid('This plugin confirmation has already been used. Review the action again.');
        applied = true;
        requireCurrentCatalogPlugin(indexed);
        if (await registered())
          return invalid(`The native marketplace ${marketplace} was registered. Review the install again.`);
        const outcome = await registration.apply();
        if (!outcome.result.ok) return outcome;
        try {
          return { ...outcome, next: await install(await verifyRegistration()) };
        } catch (error) {
          return {
            result: {
              ok: false,
              message: `Marketplace registration succeeded, but installation could not be prepared: ${readable(error)}`,
            },
          };
        }
      },
    };
  }
  return {
    inventory,
    browse,
    browseRegistered,
    prepare,
    prepareCatalogInstall,
    prepareContribution: createPluginContributionWorkflow(cwd, listMarkets),
    previewMarketplaceOffers,
  };
}

export interface AppliedPlugin {
  result: PluginResult;
  retry?: () => Promise<AppliedPlugin>;
  next?: PreparedPlugin;
}
