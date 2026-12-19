export const pluginClients = { claude: 'Claude Code', copilot: 'GitHub Copilot CLI', omp: 'Oh My Pi' } as const;
export type PluginClient = keyof typeof pluginClients;
export type PluginScope = 'user' | 'project' | 'local' | 'managed';
export type CatalogPluginEntry = {
  client: PluginClient;
  marketplace: string;
  id: string;
  description?: string;
  version?: string;
  sourcePath?: string;
};
export type CatalogMarketplace = { name: string; catalog: string; repository: string };

export type CatalogPlugin = CatalogPluginEntry & {
  kind: 'plugin';
  catalog: string;
  repository: string;
  ref: string;
};
export function catalogPluginGroupKey(target: CatalogPlugin): string {
  const { catalog, repository, ref, id, sourcePath, client } = target;
  return JSON.stringify(
    sourcePath
      ? ['package', catalog, repository.toLowerCase(), ref, id.slice(0, id.indexOf('@')), sourcePath]
      : ['offer', catalog, repository.toLowerCase(), ref, client, id],
  );
}

export const pluginOperations = [
  'install',
  'update',
  'enable',
  'disable',
  'uninstall',
  'marketplace-add',
  'marketplace-update',
  'marketplace-remove',
] as const;
export type PluginOperation = (typeof pluginOperations)[number];

export interface NativePlugin {
  client: PluginClient;
  id: string;
  marketplace?: string;
  provenance?: string;
  version?: string;
  scope?: string;
  enabled?: boolean;
  status?: string;
  components?: string[];
  installed: boolean;
  description?: string;
  operations: PluginOperation[];
}

export function isInstalledMarketplacePlugin({ client, installed, marketplace }: NativePlugin): boolean {
  if (!installed || !marketplace) return false;
  return client !== 'claude' || !['builtin', 'inline', 'skills-dir', 'synced'].includes(marketplace);
}

export interface NativeMarketplace {
  client: PluginClient;
  name: string;
  source: string;
  builtIn?: boolean;
  unsupportedContributionSource?: true;
}

export interface PluginInventory {
  plugins: NativePlugin[];
  marketplaces: NativeMarketplace[];
  clients: { client: PluginClient; issues: string[] }[];
  copilotProjectPlugins?: string[];
}

export interface PluginRequest {
  client: PluginClient;
  operation: PluginOperation;
  target: string;
  scope?: PluginScope;
}

export interface PluginReview extends PluginRequest {
  provenance: string;
  components?: string[];
  notice?: string;
  projectSettings?: string;
}

export interface NativeApproval {
  command: string;
  digest: string;
}
export interface PluginResult {
  ok: boolean;
  message: string;
  approval?: NativeApproval;
}

export function isPluginClient(value: unknown): value is PluginClient {
  return typeof value === 'string' && Object.hasOwn(pluginClients, value);
}

export function isPluginRequestTarget(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 4096 &&
    value.trim() === value &&
    !value.startsWith('-') &&
    !/[\x00-\x1f\x7f-\x9f]/.test(value)
  );
}

export function pluginScopes(
  client: PluginClient,
  operation: PluginOperation,
  plugin?: NativePlugin,
): readonly PluginScope[] {
  if (operation.startsWith('marketplace-')) return [];
  if (client === 'copilot') return operation === 'install' ? ['user', 'project'] : [];
  if (client === 'claude') {
    if (plugin?.marketplace === 'synced') return [];
    if (plugin?.installed && operation !== 'install') {
      return (['user', 'project', 'local', 'managed'] as const).filter((scope) => scope === plugin.scope);
    }
    return ['user', 'project', 'local'];
  }
  if (plugin && !plugin.marketplace) return [];
  if (plugin?.installed && operation !== 'install')
    return (['user', 'project'] as const).filter((scope) => scope === plugin.scope);
  return ['user', 'project'];
}

export function pluginReviewLines(review: PluginReview): string[] {
  return [
    `${review.operation}: ${review.target}`,
    `Provenance: ${review.provenance}`,
    `Client: ${pluginClients[review.client]}`,
    `Scope: ${review.scope ?? 'No selectable scope for this action'}`,
    ...(review.projectSettings
      ? [`Repository settings: ${review.projectSettings}`]
      : review.operation.startsWith('marketplace-')
        ? []
        : [
            `Components: ${review.components?.join(', ') || 'Unknown'}`,
            'Review only; not a security audit. Plugins can run code with your permissions.',
          ]),
    ...(review.notice ? [review.notice] : []),
  ];
}
