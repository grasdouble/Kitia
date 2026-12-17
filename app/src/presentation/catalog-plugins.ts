import { pluginClients, type CatalogPlugin, type PluginInventory } from '../core/plugins/model.js';
import { githubMarketplaceRepository } from '../core/plugins/repository.js';
import { matchesSearchText } from '../core/resources/search.js';

export type CatalogPluginGroup = {
  kind: 'plugin';
  key: string;
  id: string;
  catalog: string;
  repository: string;
  ref: string;
  description?: string;
  sourcePath?: string;
  targets: CatalogPlugin[];
};

export function groupCatalogPlugins(entries: CatalogPlugin[]): CatalogPluginGroup[] {
  const groups = new Map<string, CatalogPluginGroup>();
  for (const target of entries) {
    const { catalog, repository, ref, description, sourcePath } = target;
    const id = target.id.slice(0, target.id.indexOf('@'));
    const key = JSON.stringify(
      sourcePath
        ? ['package', catalog, repository.toLowerCase(), ref, id, sourcePath]
        : ['offer', catalog, repository.toLowerCase(), ref, target.client, target.id],
    );
    const group = groups.get(key);
    if (group) {
      group.targets.push(target);
      group.description ??= description;
    } else {
      groups.set(key, {
        kind: 'plugin',
        key,
        id,
        catalog,
        repository,
        ref,
        description,
        sourcePath,
        targets: [target],
      });
    }
  }
  return [...groups.values()];
}

export function matchesCatalogPlugin(group: CatalogPluginGroup, query: string): boolean {
  return matchesSearchText(query, [
    group.catalog,
    group.kind,
    group.repository,
    group.sourcePath,
    ...group.targets.flatMap((target) => [target.id, target.description, target.client, pluginClients[target.client]]),
  ]);
}

export function catalogPluginState(
  target: CatalogPlugin,
  inventory?: PluginInventory | null,
): {
  state: 'installed' | 'not-installed' | 'unknown';
  text: string;
} {
  if (!inventory)
    return { state: 'unknown', text: inventory === null ? 'Inventory unavailable' : 'Checking native inventory…' };
  const projectDeclaration = target.client === 'copilot' && inventory.copilotProjectPlugins?.includes(target.id);
  const suffix = projectDeclaration ? ' · Declared in project settings' : '';
  const client = inventory.clients.find((entry) => entry.client === target.client);
  if (!client || client.issues.some((issue) => issue.startsWith('Installed plugins unavailable:'))) {
    return { state: 'unknown', text: `Inventory unavailable${suffix}` };
  }
  const installs = inventory.plugins.filter(
    (plugin) => plugin.installed && plugin.client === target.client && plugin.id === target.id,
  );
  if (!installs.length) return { state: 'not-installed', text: `Not installed${suffix}` };
  const registration = inventory.marketplaces.find(
    (market) => market.client === target.client && market.name === target.marketplace,
  );
  if (
    registration &&
    (registration.unsupportedContributionSource ||
      githubMarketplaceRepository(registration.source)?.toLowerCase() !== target.repository.toLowerCase())
  ) {
    return { state: 'unknown', text: 'Native marketplace points to a different source' };
  }
  const scopes = installs.map((plugin) =>
    [
      plugin.scope ?? (target.client === 'copilot' ? undefined : 'no selectable scope'),
      plugin.enabled === undefined ? 'activation unknown' : plugin.enabled ? 'enabled' : 'disabled',
      plugin.version,
    ]
      .filter(Boolean)
      .join(', '),
  );
  return { state: 'installed', text: `Installed (${scopes.join('; ')})${suffix}` };
}

export function catalogPluginSummary(group: CatalogPluginGroup, inventory?: PluginInventory | null): string {
  let installed = 0;
  let known = 0;
  for (const target of group.targets) {
    const { state } = catalogPluginState(target, inventory);
    if (state !== 'unknown') known++;
    if (state === 'installed') installed++;
  }
  return known ? `${installed}/${group.targets.length}${known === group.targets.length ? '' : ' ?'}` : '?';
}
