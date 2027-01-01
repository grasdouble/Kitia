import { marketplaceSourceId } from '@grasdouble/kitia-domain/plugins';

// Where the resources and the plugins of a catalog are installed. No rendering here.

export const pluginClientNames = { claude: 'Claude Code', copilot: 'GitHub Copilot CLI', omp: 'Oh My Pi' };

function sameResource(installed, { key, catalog, kind, id }) {
  if (key && installed.sourceKey === key) return true;
  return installed.managed && installed.catalog === catalog && installed.kind === kind && installed.id === id;
}

// `both`, `user`, `project` or nothing.
export function installedScope(resource, { current, other, scope } = {}) {
  const otherScope = scope === 'user' ? 'project' : 'user';
  const scopes = [
    [scope, current],
    [otherScope, other],
  ]
    .filter(([, resources]) => resources?.some((installed) => sameResource(installed, resource)))
    .map(([name]) => name);
  return scopes.length === 2 ? 'both' : scopes[0];
}

function pointsElsewhere(offer, { marketplaces }) {
  const market = marketplaces.find(({ client, name }) => client === offer.client && name === offer.marketplace);
  return market && marketplaceSourceId(market.source) !== marketplaceSourceId(offer.repository);
}

function installation({ client, scope, enabled, version }) {
  const activation = enabled === undefined ? 'activation unknown' : enabled ? 'enabled' : 'disabled';
  // Copilot does not tell where it keeps a plugin.
  const place = client === 'copilot' ? undefined : (scope ?? 'no selectable scope');
  return [place, activation, version].filter(Boolean).join(', ');
}

function unreadable({ clients }, client) {
  const issues = clients.find((entry) => entry.client === client)?.issues;
  return !issues || issues.some((issue) => issue.startsWith('Installed plugins unavailable:'));
}

// A declaration in the project settings is not an installation of its own.
const isInstalled = ({ installed, status }) => installed && status !== 'Project declaration';

function installedState(offer, inventory, suffix) {
  const found = inventory.plugins.filter(
    (plugin) => plugin.client === offer.client && plugin.id === offer.id && isInstalled(plugin),
  );
  if (!found.length) return { state: 'absent', text: `Not installed${suffix}` };
  if (pointsElsewhere(offer, inventory)) {
    return { state: 'unknown', text: 'Native marketplace points to a different source' };
  }
  return { state: 'installed', text: `Installed (${found.map(installation).join('; ')})${suffix}` };
}

// The state of the plugin in the client of the offer. `inventory` is undefined until the clients are read, and null
// when they cannot be.
export function offerState(offer, inventory) {
  if (inventory === undefined) return { state: 'unknown', text: 'Checking native inventory…' };
  if (inventory === null) return { state: 'unknown', text: 'Inventory unavailable' };
  const declared = offer.client === 'copilot' && inventory.copilotProjectPlugins?.includes(offer.id);
  const suffix = declared ? ' · Declared in project settings' : '';
  if (unreadable(inventory, offer.client)) return { state: 'unknown', text: `Inventory unavailable${suffix}` };
  return installedState(offer, inventory, suffix);
}

// The number of clients with the plugin, and `?` when some cannot tell.
export function installedClients({ offers }, inventory) {
  const states = offers.map((offer) => offerState(offer, inventory).state);
  const known = states.filter((state) => state !== 'unknown').length;
  if (!known) return '?';
  const installed = states.filter((state) => state === 'installed').length;
  return `${installed}/${states.length}${known === states.length ? '' : ' ?'}`;
}
