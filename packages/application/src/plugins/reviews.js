import { githubMarketplaceRepository } from '@grasdouble/kitia-domain/plugins';

// What a change of a native plugin does, for the user to read before it is confirmed. Everything here only reads.

const unknownSource = 'Unknown (not reported by client)';
const marketplaceOf = (id) => id.slice(id.lastIndexOf('@') + 1);

async function offeredPlugin(adapter, { client, id }) {
  const offers = await adapter.browseOffers(marketplaceOf(id));
  const offered = offers.find(({ plugin }) => plugin.id === id)?.plugin;
  if (offered) return offered;
  // Claude also adds a plugin that is installed in another scope, and that its marketplace no longer offers.
  const plugins = client === 'claude' ? await adapter.listPlugins() : [];
  const installed = plugins.find((plugin) => plugin.id === id && plugin.operations.includes('update'));
  if (!installed) throw new Error('This plugin is not offered by the selected marketplace.');
  return { ...installed, components: undefined };
}

async function reviewProject(adapter, { id, sourceRepository }) {
  const { repository, projectSettings, addedMarketplace } = await adapter.reviewProjectPlugin(id, sourceRepository);
  const added = addedMarketplace ? `Add marketplace ${addedMarketplace} to the repository settings. ` : '';
  return {
    provenance: `https://github.com/${repository}`,
    projectSettings,
    notice: `${added}Copilot will resolve the plugin when you open this project. Kitia does not change user activation, other repositories, or the installed version.`,
  };
}

async function reviewInstall(adapter, request) {
  const { provenance, components } = await offeredPlugin(adapter, request);
  if (request.client === 'copilot' && request.scope === 'project') return reviewProject(adapter, request);
  return { provenance: provenance ?? marketplaceOf(request.id), components };
}

// Copilot changes a plugin in all its scopes, and some plugins of the others have none.
function inScope({ client, scope }) {
  return (plugin) => (scope === undefined ? client === 'copilot' || !plugin.scope : plugin.scope === scope);
}

async function installedPlugin(adapter, request) {
  const { operation, id } = request;
  const matches = (await adapter.listPlugins()).filter((plugin) => plugin.id === id).filter(inScope(request));
  if (matches.length !== 1) throw new Error('Choose exactly one installed plugin and its native installation scope.');
  if (!matches[0].operations.includes(operation))
    throw new Error('This native plugin does not support the requested operation.');
  return matches[0];
}

// An update comes from the marketplace, whatever the installed copy came from.
async function sourceOf(adapter, { operation }, { provenance, marketplace }) {
  if (!marketplace || (provenance && operation !== 'update')) return provenance ?? marketplace;
  const registered = (await adapter.listMarketplaces()).find(({ name }) => name === marketplace);
  return registered?.source ?? provenance ?? marketplace;
}

async function reviewInstalled(adapter, request) {
  const { operation, client } = request;
  const plugin = await installedPlugin(adapter, request);
  return {
    provenance: (await sourceOf(adapter, request, plugin)) ?? unknownSource,
    components: operation === 'update' ? undefined : plugin.components,
    notice:
      operation === 'uninstall' && client === 'claude' ? 'Native uninstall can delete saved plugin data.' : undefined,
  };
}

export async function reviewChange(adapter, request) {
  const { operation, client, id, scope } = request;
  const details = await (operation === 'install' ? reviewInstall : reviewInstalled)(adapter, request);
  await adapter.requireSupport(operation, scope);
  return { operation, client, id, scope, ...details };
}

function registrationReview({ client, marketplace, source }, { id, catalog }) {
  const place = client === 'claude' ? '' : ' in the native client configuration';
  return {
    operation: 'marketplace-add',
    client,
    id: source,
    // Claude keeps the marketplaces that Kitia adds in its user settings; the others have no scope for them.
    scope: client === 'claude' ? 'user' : undefined,
    provenance: source,
    notice: `Register ${marketplace} for ${id} from ${catalog}${place}. Installation requires a separate confirmation.`,
  };
}

// The changes of one catalog installation, each with its own confirmation: the registration of its marketplace when it
// is `required`, then the installation. The offers of a marketplace can only be read once it is registered.
export async function reviewCatalogInstall(adapter, offer, scope, required) {
  const { id, client, catalog, sourceRepository } = offer;
  const request = { operation: 'install', client, id, scope };
  if (client === 'copilot' && scope === 'project')
    return [{ ...request, ...(await reviewProject(adapter, { id, sourceRepository })) }];
  const repository = `https://github.com/${githubMarketplaceRepository(sourceRepository)}`;
  const notice = `Catalog: ${catalog} (${repository}). The native client selects the package version.`;
  if (required) await adapter.requireSupport('marketplace-add');
  await adapter.requireSupport('install', scope);
  if (required) return [registrationReview(required, offer), { ...request, provenance: repository, notice }];
  return [{ ...request, ...(await reviewInstall(adapter, request)), notice }];
}

// What each client does with the plugins of a marketplace it removes.
const removalNotices = {
  claude:
    'Only the user declaration is removed. If it is the last declaration, Claude can uninstall plugins and delete their saved data.',
  copilot:
    'Copilot can refuse removal while plugins from this marketplace are installed. Kitia does not force removal.',
  omp: 'Installed plugins are retained.',
};

// Kitia only adds and removes the marketplaces that Claude keeps in its user settings.
const marketplaceScope = (client) => (client === 'claude' ? 'user' : undefined);

export async function reviewMarketplaceChange(adapter, { operation, client, registrationId }) {
  const registrations = await adapter.listMarketplaces();
  const registration = registrations.find((entry) => entry.registrationId === registrationId);
  if (!registration) throw new Error('This marketplace is not registered in the selected client.');
  const removes = operation === 'marketplace-remove';
  if (removes && registration.builtIn) throw new Error('This built-in marketplace cannot be removed.');
  await adapter.requireSupport(operation);
  return {
    operation,
    client,
    id: registration.name,
    provenance: registration.source,
    scope: removes ? marketplaceScope(client) : undefined,
    notice: removes ? removalNotices[client] : undefined,
  };
}

export async function reviewRegistration(adapter, client) {
  await adapter.listMarketplaces();
  await adapter.requireSupport('marketplace-add');
  return { client, ready: true, scope: marketplaceScope(client) };
}
