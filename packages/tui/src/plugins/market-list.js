import { githubMarketplaceRepository, marketplaceSourceId } from '@grasdouble/kitia-domain/plugins';

import { clientsOf, marketplaceKey } from './offer-list.js';
import { clientName } from './texts.js';

// The marketplaces as the page that manages them lists them. No rendering here.

const clients = ['claude', 'copilot', 'omp'];
const sourceKey = (id) => JSON.stringify(['source', id]);

// The marketplaces that the catalogs name, once each with all the catalogs that name them.
function catalogGroups(discovered) {
  const groups = new Map();
  for (const { recognizedId, name, source } of discovered) {
    const key = sourceKey(recognizedId);
    if (groups.has(key)) continue;
    const address = `https://github.com/${source}`;
    const naming = discovered.filter((entry) => entry.recognizedId === recognizedId).map(({ catalog }) => catalog);
    groups.set(key, { key, name, source: address, target: address, catalogs: [...new Set(naming)], registrations: [] });
  }
  return groups;
}

// A repository that a client reaches over SSH can refuse any other address.
const overSsh = (source) => /^(?:git@|ssh:)/i.test(source);

// What registers the source of a registration in another client. A built-in or pinned one has nothing to add.
function registrationTarget({ source, builtIn, unsupportedContributionSource }) {
  const id = builtIn ? undefined : marketplaceSourceId(source);
  if (!id || id.includes(' # ')) return undefined;
  if (id.startsWith('local:')) return id.slice('local:'.length);
  if (unsupportedContributionSource) return undefined;
  const address = source.replace(/^(?:GitHub|URL):\s+/i, '');
  return overSsh(address) ? address : `https://github.com/${githubMarketplaceRepository(source).toLowerCase()}`;
}

function groupKey(market, declared) {
  const id = market.builtIn && marketplaceSourceId(market.source);
  // A client manages its built-in marketplaces itself: only a catalog that declares the source gives it a shared row.
  return id && declared.has(sourceKey(id)) ? sourceKey(id) : marketplaceKey(market);
}

// `{ key, name, source, target, catalogs, registrations }` for each marketplace, with the ones of the catalogs that no
// client has.
export function groupMarketplaces(markets, discovered) {
  const declared = catalogGroups(discovered);
  const groups = new Map();
  for (const market of markets) {
    const key = groupKey(market, declared);
    const group = groups.get(key);
    if (group) group.registrations.push(market);
    else {
      const { catalogs = [], target = registrationTarget(market) } = declared.get(key) ?? {};
      groups.set(key, { key, name: market.name, source: market.source, target, catalogs, registrations: [market] });
    }
  }
  return [...groups.values(), ...[...declared.values()].filter(({ key }) => !groups.has(key))];
}

function matches({ name, source, catalogs, registrations }, query) {
  const values = [
    name,
    source,
    ...catalogs,
    ...registrations.flatMap((market) => [market.name, market.source, clientName(market.client)]),
  ];
  return values.some((value) => value.toLocaleLowerCase().includes(query));
}

const sortKeys = {
  marketplace: () => '',
  clients: ({ registrations }) => clientsOf(registrations).join('/'),
};

export function arrangeMarketplaces(groups, { query, sort }) {
  const text = query.trim().toLocaleLowerCase();
  const keyOf = sortKeys[sort];
  return groups
    .filter((group) => !text || matches(group, text))
    .sort(
      (left, right) =>
        keyOf(left).localeCompare(keyOf(right)) ||
        left.name.localeCompare(right.name) ||
        left.source.localeCompare(right.source),
    );
}

export const removableRegistrations = ({ registrations }) => registrations.filter(({ builtIn }) => !builtIn);

// The clients that a source can still be added to.
export function missingClients({ target, registrations }) {
  if (!target) return [];
  return clients.filter((client) => !registrations.some((market) => market.client === client));
}

export function registrationState({ registrations }) {
  if (!registrations.length) return 'Not registered';
  return registrations.every(({ builtIn }) => builtIn) ? 'Built-in marketplace' : 'Registered marketplace';
}
