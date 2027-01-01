import { githubMarketplaceRepository, marketplaceSourceId } from '@grasdouble/kitia-domain/plugins';

import { inspectionOf, pluginFiles, repositoryAt } from './demoCatalogs.ts';
import { unreadRepository } from './demoData.ts';

const team = 'https://github.com/grasdouble/demo-team';
const names: Record<string, string> = { claude: 'Claude Code', copilot: 'GitHub Copilot CLI', omp: 'Oh My Pi' };
const operations = ['update', 'enable', 'disable', 'uninstall'];

// A directory or another host has no sample of its own.
function marketplaceOf(source: string) {
  const repository = githubMarketplaceRepository(source.split('#')[0]);
  return repository ? repositoryAt(`https://github.com/${repository}`).sample : unreadRepository(source);
}

const sameSource = (left: string, right: string) =>
  (marketplaceSourceId(left) ?? left) === (marketplaceSourceId(right) ?? right);

/** A plugin client that only exists in this page. `registered` and `installed` are what it starts with. */
function createDemoClient(client: string, registered: string[], installed: string[]) {
  const done = { ok: true, message: `Demo only: ${names[client]} was not started. Only this page changed.` };
  const register = (source: string) => {
    const name = marketplaceOf(source).marketplace!;
    return { registrationId: name, name, source };
  };
  const markets = registered.map(register);
  const plugins: any[] = [];
  const declared = new Set<string>();

  const offersOf = (market: any) =>
    marketplaceOf(market.source).plugins.map(({ name, description, version }) => ({
      market: { client, ...market },
      plugin: {
        client,
        id: `${name}@${market.name}`,
        marketplace: market.name,
        provenance: market.source,
        description,
        version,
        components: ['1 command'],
        installed: false,
        operations: ['install'],
      },
    }));
  const install = (id: string, scope: string) => {
    if (plugins.some((plugin) => plugin.id === id && plugin.scope === scope)) return;
    const { plugin } = markets.flatMap(offersOf).find((offer) => offer.plugin.id === id)!;
    plugins.push({ ...plugin, scope, installed: true, enabled: true, operations });
  };
  for (const id of installed) install(id, 'user');
  const matching = (id: string, scope?: string) =>
    plugins.filter((plugin) => plugin.id === id && (!scope || plugin.scope === scope));
  const enable = (enabled: boolean) => async (id: string, scope?: string) => {
    for (const plugin of matching(id, scope)) plugin.enabled = enabled;
    return done;
  };

  return {
    async requireSupport() {},
    listMarketplaces: async () => [...markets],
    listPlugins: async () =>
      plugins.map(({ scope, ...plugin }) => ({ ...plugin, ...(client !== 'copilot' && { scope }) })),
    listProjectPluginDeclarations: async () => (client === 'copilot' ? [...declared] : undefined),
    async browseOffers(name: string) {
      const market = markets.find((entry) => entry.name === name)!;
      return offersOf(market).filter(({ plugin }) => !matching(plugin.id).length);
    },
    async reviewProjectPlugin(_id: string, source: string) {
      const repository = githubMarketplaceRepository(source);
      if (!repository) throw new Error('Copilot Project activation requires a GitHub catalog repository.');
      return { repository, projectSettings: '.github/copilot/settings.json' };
    },
    async register(source: string) {
      const market = register(source);
      const registered = markets.find(({ name }) => name === market.name);
      if (registered && !sameSource(registered.source, source))
        throw new Error(`Marketplace ${market.name} is already registered from ${registered.source}.`);
      if (!registered) markets.push(market);
      return { ok: true, message: `Demo only: ${names[client]} was not started.` };
    },
    refresh: async () => done,
    async remove(registrationId: string) {
      const kept = markets.filter((market) => market.registrationId !== registrationId);
      markets.splice(0, markets.length, ...kept);
      return done;
    },
    async installPlugin(id: string, scope: string) {
      if (client === 'copilot' && scope === 'project') declared.add(id);
      else install(id, scope);
      return done;
    },
    updatePlugin: async () => done,
    enablePlugin: enable(true),
    disablePlugin: enable(false),
    async removePlugin(id: string, scope?: string) {
      for (const plugin of matching(id, scope)) plugins.splice(plugins.indexOf(plugin), 1);
      return done;
    },
  };
}

async function inspectMarketplaceOffers(offers: any[]) {
  const [offer] = offers;
  const [name] = offer.plugin.id.split('@');
  const packagePath = `plugins/${name}`;
  const files = pluginFiles({ ...offer.plugin, name });
  return {
    issues: [],
    offer,
    inspection: { root: `${offer.market.name}/${packagePath}`, packagePath, ...inspectionOf(files) },
  };
}

/** The ports of the marketplaces: three clients that differ in what they have registered and installed. */
export function createDemoMarketplace(readCatalogs: () => Promise<{ resources: any[] }>) {
  return {
    marketplaceClients: {
      claude: createDemoClient('claude', [team], ['docs-kit@demo-team']),
      copilot: createDemoClient('copilot', [team], []),
      omp: createDemoClient('omp', [], []),
    },
    sourceInspection: { inspectMarketplaceOffers },
    async discoverSources() {
      const { resources } = await readCatalogs();
      return resources
        .filter(({ kind }) => kind === 'plugin')
        .map(({ repository, marketplace, catalog }) => ({
          recognizedId: marketplaceSourceId(repository),
          name: marketplace,
          catalog,
          source: repository,
        }));
    },
  };
}
