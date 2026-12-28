import { marketplaceSourceId } from '@grasdouble/kitia-domain/plugins';

import { safeText } from '../dashboard/safe-text.js';
import { clientName, unverifiedLines } from './texts.js';

// The offers of the marketplaces as the page lists them. No rendering here.

const clients = ['claude', 'copilot', 'omp'];

// The registrations of one source are one marketplace, whichever client reports it. A client manages its built-in ones
// itself.
export function marketplaceKey({ recognizedId, source, unsupportedContributionSource, builtIn, client, name }) {
  const id = recognizedId ?? (unsupportedContributionSource ? undefined : marketplaceSourceId(source));
  return JSON.stringify(id && !builtIn ? ['source', id] : ['registration', client, name, source]);
}

function groupedBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

const shortName = ({ id }) => id.split('@')[0];

// Every client that lists one of these markets, in the usual order.
export const clientsOf = (markets) => clients.filter((client) => markets.some((market) => market.client === client));

export const marketLabel = ({ client, name }) => `${clientName(client)} · ${name}`;

// The names of the registered marketplaces for the filter: two of the same name are told apart by their source.
export function marketplaceNames(markets) {
  const groups = [...groupedBy(markets, marketplaceKey)].map(([key, [first]]) => ({ key, first }));
  const named = groupedBy(groups, ({ first }) => first.name);
  return new Map(
    groups.map(({ key, first }) => [
      named.get(first.name).length === 1 ? first.name : `${first.source} · ${marketLabel(first)}`,
      key,
    ]),
  );
}

function matches({ market, plugin }, query) {
  const values = [market.name, market.source, clientName(market.client), plugin.id, plugin.description, plugin.version];
  return values.some((value) => value?.toLocaleLowerCase().includes(query));
}

const sortKeys = {
  name: () => '',
  marketplace: ({ offers }) => offers[0].market.name,
  clients: ({ offers }) => clientsOf(offers.map(({ market }) => market)).join('/'),
};

// `{ key, name, offers }` for each plugin of each marketplace. `client` and `marketplace` hold the names chosen in the
// filters, or nothing.
export function arrangeOffers(offers, markets, { query, client, marketplace, sort }) {
  const wanted = marketplaceNames(markets).get(marketplace);
  const offered = offers.filter(
    ({ market }) =>
      (!client || clientName(market.client) === client) && (!marketplace || marketplaceKey(market) === wanted),
  );
  const text = query.trim().toLocaleLowerCase();
  const groups = groupedBy(offered, ({ market, plugin }) =>
    JSON.stringify([marketplaceKey(market), shortName(plugin)]),
  );
  const rows = [...groups]
    .filter(([, group]) => !text || group.some((offer) => matches(offer, text)))
    .map(([key, group]) => ({ key, name: shortName(group[0].plugin), offers: group }));
  const keyOf = sortKeys[sort];
  if (!keyOf) return rows;
  return rows.sort((left, right) => keyOf(left).localeCompare(keyOf(right)) || left.name.localeCompare(right.name));
}

export const installableOffers = ({ offers }) => offers.filter(({ plugin }) => plugin.operations?.includes('install'));

export const previewableOffers = ({ offers }) => offers.filter(({ plugin }) => !plugin.installed);

// What could not be read, one line each: the inventory of each client, then the marketplaces.
export function listingIssues({ inventory, unavailable }) {
  return [
    ...inventory.clients.flatMap(({ client, issues }) => issues.map((issue) => `${clientName(client)}: ${issue}`)),
    ...unverifiedLines(unavailable.map(({ error, ...market }) => ({ market, message: safeText(error.message) }))),
  ].map((line) => line.replace(/[\r\n\t]/g, ' '));
}

export function emptyText({ loading, filtered, issues, markets }) {
  if (loading) return 'Reading native marketplaces…';
  if (filtered) return 'No matching results.';
  if (issues.length) return 'No results. Open Client / marketplace issues for details.';
  return markets?.length ? 'No plugin offers.' : 'No native marketplaces registered.';
}
